import { Router, type Request, type Response } from "express";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { OAuth2Client } from "google-auth-library";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { checkout, paymentState, sandboxKeys, shopOrigin } from "../lib/liqpay.js";

const router = Router();
const derive = promisify(scrypt);
const credentials = z.object({ email: z.email().max(254).transform(s => s.toLowerCase()), password: z.string().min(10).max(128) });
const registration = credentials.extend({ name: z.string().trim().min(1).max(80).optional() });
const profile = { id: true, name: true, email: true } as const;
const cookie = "volt_session";
const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: shopOrigin.startsWith("https:"), path: "/api/customer" };
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST" && (req.headers.origin !== shopOrigin || !req.is("application/json"))) {
        return res.sendStatus(403);
    }
    next();
});

async function customer(req: Request) {
    const token = req.headers.cookie?.match(/(?:^|;\s*)volt_session=([0-9a-f]{64})(?:;|$)/)?.[1];
    if (!token) return null;
    return prisma.user.findFirst({ where: { sessionHash: hash(token), sessionUntil: { gt: new Date() }, role: "CUSTOMER" }, select: profile });
}

async function login(res: Response, id: number) {
    const token = randomBytes(32).toString("hex");
    const maxAge = 7 * 86400000;
    const user = await prisma.user.update({ where: { id }, data: { sessionHash: hash(token), sessionUntil: new Date(Date.now() + maxAge) }, select: profile });
    res.cookie(cookie, token, { ...cookieOptions, maxAge }).json(user);
}

router.get("/me", async (req, res) => { res.json(await customer(req)); });
const google = new OAuth2Client();
router.get("/google/config", (_req, res) => {
    res.json({ clientId: process.env.GOOGLE_CLIENT_ID || null });
});
router.post("/google", async (req, res) => {
    const audience = process.env.GOOGLE_CLIENT_ID;
    if (!audience) return res.sendStatus(503);
    const input = z.object({ credential: z.string().min(1).max(8192) }).safeParse(req.body);
    if (!input.success) return res.sendStatus(400);
    const ticket = await google.verifyIdToken({ idToken: input.data.credential, audience }).catch(() => null);
    const identity = ticket?.getPayload();
    if (!identity?.sub || !identity.email_verified || !identity.email) return res.sendStatus(401);
    let account = await prisma.user.findUnique({ where: { googleSub: identity.sub } });
    if (!account) {
        const email = identity.email.toLowerCase();
        try {
            account = await prisma.user.create({ data: {
                googleSub: identity.sub, email, name: identity.name || email,
                passwordHash: "", // Google-only accounts have no password credential.
            } });
        } catch (error) {
            if ((error as { code?: string }).code !== "P2002") throw error;
            account = await prisma.user.findUnique({ where: { googleSub: identity.sub } });
            if (!account) return res.sendStatus(409);
        }
    }
    if (account.role !== "CUSTOMER") return res.sendStatus(403);
    await login(res, account.id);
});
router.post("/register", async (req, res) => {
    const parsed = registration.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const { password, email } = parsed.data;
    const name = parsed.data.name ?? email.slice(0, email.lastIndexOf("@")).slice(0, 80);
    const salt = randomBytes(16).toString("hex");
    const key = await derive(password, salt, 64) as Buffer;
    try {
        const user = await prisma.user.create({ data: { name, email, passwordHash: salt + ":" + key.toString("hex") } });
        await login(res, user.id);
    } catch (error) {
        if ((error as { code?: string }).code === "P2002") return res.sendStatus(409);
        throw error;
    }
});
router.post("/login", async (req, res) => {
    const parsed = credentials.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
    const [salt, stored] = user?.passwordHash.split(":") ?? [];
    const key = await derive(parsed.data.password, salt || "unknown-login", 64) as Buffer;
    const expected = Buffer.from(stored || "", "hex");
    if (!user) return res.status(401).json({ code: "REGISTRATION_REQUIRED" });
    if (user.role !== "CUSTOMER" || expected.length !== key.length || !timingSafeEqual(expected, key)) {
        return res.status(401).json({ code: "INVALID_CREDENTIALS" });
    }
    await login(res, user.id);
});
router.post("/logout", async (req, res) => {
    const user = await customer(req);
    if (user) await prisma.user.update({ where: { id: user.id }, data: { sessionHash: null, sessionUntil: null } });
    res.clearCookie(cookie, cookieOptions).json({ signedOut: true });
});

const lines = z.array(z.object({ productId: z.int().positive(), quantity: z.int().min(1).max(10000) })).min(1).max(100);
const newOrder = z.object({ requestId: z.uuid(), items: lines });
const total = (items: { quantity: number; priceCents: number }[]) =>
    items.reduce((sum, item) => sum + item.quantity * item.priceCents, 0);

router.post("/orders", async (req, res) => {
    const user = await customer(req);
    if (!user) return res.sendStatus(401);
    const parsed = newOrder.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const { items, requestId } = parsed.data;
    if (new Set(items.map(i => i.productId)).size !== items.length) return res.sendStatus(400);
    sandboxKeys();
    const ref = "volt-" + user.id + "-" + requestId;
    const order = await prisma.$transaction(async tx => {
        const existing = await tx.order.findUnique({ where: { paymentRef: ref }, include: { items: true } });
        if (existing) return existing;
        const orderItems = [];
        for (const item of items) {
            const reserved = await tx.product.updateMany({ where: { id: item.productId, stock: { gte: item.quantity }, priceCents: { gt: 0 } }, data: { stock: { decrement: item.quantity } } });
            if (!reserved.count) throw Object.assign(new Error("Unavailable product"), { status: 409 });
            const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
            orderItems.push({ ...item, priceCents: product.priceCents });
        }
        return tx.order.create({ data: { userId: user.id, paymentRef: ref, items: { create: orderItems } }, include: { items: true } });
    });
    if (order.status !== "PENDING") return res.sendStatus(409);
    const cents = total(order.items);
    res.json({ ...checkout(ref, cents), ref, cents, id: order.id, status: order.status });
});

router.get("/orders", async (req, res) => {
    const user = await customer(req);
    if (!user) return res.sendStatus(401);
    const orders = await prisma.order.findMany({ where: { userId: user.id, paymentRef: { not: null } }, orderBy: { id: "desc" }, include: { items: true } });
    res.json(orders.map(o => ({ id: o.id, ref: o.paymentRef, status: o.status, cents: total(o.items) })));
});

router.post("/orders/:ref/:operation", async (req, res) => {
    const user = await customer(req);
    if (!user) return res.sendStatus(401);
    const order = await prisma.order.findFirst({ where: { userId: user.id, paymentRef: req.params.ref }, include: { items: true } });
    if (!order?.paymentRef) return res.sendStatus(404);
    const cents = total(order.items);
    if (req.params.operation === "checkout") {
        if (order.status !== "PENDING") return res.sendStatus(409);
        return res.json(checkout(order.paymentRef, cents));
    }
    const pay = req.params.operation === "sandbox-pay";
    if (!pay && req.params.operation !== "status") return res.sendStatus(404);
    if (order.status === "PENDING") {
        const status = await paymentState(order.paymentRef, cents, pay);
        if (status !== "PENDING") await prisma.$transaction(async tx => {
            const updated = await tx.order.updateMany({ where: { id: order.id, status: "PENDING" }, data: { status } });
            if (updated.count && status === "FAILED") {
                for (const item of order.items) await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity } } });
            }
        });
    }
    res.json(await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true } }));
});

export default router;
