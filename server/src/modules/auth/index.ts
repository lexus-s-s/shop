import { Router, urlencoded } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { demoEnabled } from "../../config.js";
import { authenticateGoogle, authenticatePassword, register } from "./credentials.js";
import { currentCustomer, logout, startSession } from "./session.js";

export { requireCustomer, type CustomerResponse } from "./session.js";
export const authRouter = Router();

const credentials = z.object({
    email: z.email().max(254).transform(email => email.toLowerCase()),
    password: z.string().min(10).max(128),
});
const registration = credentials.extend({ name: z.string().trim().min(1).max(80).optional() });
const googleCredential = z.object({ credential: z.string().min(1).max(8192) });

// Bound expensive authentication work even when requests pass through multiple proxies.
const authLimit = rateLimit({
    windowMs: 60_000,
    limit: 120,
    keyGenerator: () => "auth",
    legacyHeaders: false,
    standardHeaders: "draft-7",
    message: { error: "Too many requests" },
});
authRouter.post(["/login", "/register", "/google", "/demo"], authLimit);

// GIS sends a cross-site form POST in redirect mode. Keep other customer writes
// behind the existing same-origin JSON guard.
export const googleRedirect = Router();
googleRedirect.post("/", authLimit, urlencoded({ extended: false, limit: "16kb", inflate: false }), async (req, res) => {
    const audience = process.env.GOOGLE_CLIENT_ID;
    const input = googleCredential.extend({ g_csrf_token: z.string().min(1).max(1024) }).safeParse(req.body);
    const cookies = req.headers.cookie?.split(";").map(part => part.trim())
        .filter(part => part.startsWith("g_csrf_token="));
    const fail = () => res.redirect(303, "/#google=failed");
    if (!audience || !input.success || cookies?.length !== 1 ||
        cookies[0] !== "g_csrf_token=" + input.data.g_csrf_token) return fail();

    try {
        const result = await authenticateGoogle(input.data.credential, audience);
        if ("error" in result) {
            if (result.error === "EMAIL_TAKEN") return res.redirect(303, "/#google=taken");
            return fail();
        }
        await startSession(res, result.id);
        res.redirect(303, "/#google=success");
    } catch {
        return fail();
    }
});

const passwordLimit = rateLimit({
    windowMs: 10 * 60_000,
    limit: 8,
    skipSuccessfulRequests: true,
    legacyHeaders: false,
    standardHeaders: "draft-7",
    keyGenerator: req => {
        const email = req.body?.email;
        return typeof email === "string" && email.length <= 254 ? email.toLowerCase() : "invalid";
    },
    message: { error: "Too many attempts" },
});

authRouter.get("/me", async (req, res) => {
    res.json(await currentCustomer(req));
});

authRouter.get("/config", (_req, res) => {
    res.json({ demoEnabled, clientId: process.env.GOOGLE_CLIENT_ID || null });
});

authRouter.post("/demo", async (_req, res) => {
    if (!demoEnabled) return res.sendStatus(404);
    res.json(await startSession(res, "demo"));
});

authRouter.get("/google/config", (_req, res) => {
    res.json({ clientId: process.env.GOOGLE_CLIENT_ID || null });
});

authRouter.post("/google", async (req, res) => {
    const audience = process.env.GOOGLE_CLIENT_ID;
    if (!audience) return res.sendStatus(503);
    const input = googleCredential.safeParse(req.body);
    if (!input.success) return res.sendStatus(400);
    const result = await authenticateGoogle(input.data.credential, audience);
    if ("error" in result) {
        const status = { INVALID_IDENTITY: 401, EMAIL_TAKEN: 409, FORBIDDEN: 403 };
        return res.sendStatus(status[result.error]);
    }
    res.json(await startSession(res, result.id));
});

authRouter.post("/register", passwordLimit, async (req, res) => {
    const parsed = registration.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const { email, password, name } = parsed.data;
    const account = await register(email, password, name);
    if (!account) return res.sendStatus(409);
    res.json(await startSession(res, account.id));
});

authRouter.post("/login", passwordLimit, async (req, res) => {
    const parsed = credentials.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const result = await authenticatePassword(parsed.data.email, parsed.data.password);
    if ("code" in result) return res.status(401).json(result);
    res.json(await startSession(res, result.id));
});

authRouter.post("/logout", logout);
