import { Router } from "express";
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
authRouter.post(["/login", "/register", "/google", "/demo"], rateLimit({
    windowMs: 60_000,
    limit: 120,
    keyGenerator: () => "auth",
    legacyHeaders: false,
    standardHeaders: "draft-7",
    message: { error: "Too many requests" },
}));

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
    await startSession(res, "demo");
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
    await startSession(res, result.id);
});

authRouter.post("/register", passwordLimit, async (req, res) => {
    const parsed = registration.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const { email, password, name } = parsed.data;
    const account = await register(email, password, name);
    if (!account) return res.sendStatus(409);
    await startSession(res, account.id);
});

authRouter.post("/login", passwordLimit, async (req, res) => {
    const parsed = credentials.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const result = await authenticatePassword(parsed.data.email, parsed.data.password);
    if ("code" in result) return res.status(401).json(result);
    await startSession(res, result.id);
});

authRouter.post("/logout", logout);
