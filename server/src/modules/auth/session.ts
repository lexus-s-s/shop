import { createHash, randomBytes } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { shopOrigin } from "../../config.js";
import { createDemoCustomer, findSessionCustomer, revokeSession, saveSession } from "../users/index.js";

const cookieName = "volt_session";
const cookieOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: shopOrigin.startsWith("https:"),
    path: "/api/customer",
};
const hour = 60 * 60 * 1000;

function hashToken(token: string) {
    return createHash("sha256").update(token).digest("hex");
}

function sessionHash(req: Request) {
    const cookies = req.headers.cookie?.split(";").map(value => value.trim())
        .filter(value => value.startsWith(cookieName + "="));
    if (cookies?.length !== 1) return null;
    const token = cookies[0]?.slice(cookieName.length + 1) ?? "";
    return /^[0-9a-f]{64}$/.test(token) ? hashToken(token) : null;
}

export function currentCustomer(req: Request) {
    const hash = sessionHash(req);
    return hash ? findSessionCustomer(hash) : null;
}

export type CustomerResponse = Response<unknown, { customerId: number }>;

export async function requireCustomer(req: Request, res: CustomerResponse, next: NextFunction) {
    const customer = await currentCustomer(req);
    if (!customer) return res.sendStatus(401);
    res.locals.customerId = customer.id;
    next();
}

export async function startSession(res: Response, id: number | "demo") {
    const maxAge = id === "demo" ? hour : 7 * 24 * hour;
    const token = randomBytes(32).toString("hex");
    const expires = new Date(Date.now() + maxAge);
    const profile = id === "demo"
        ? await createDemoCustomer(hashToken(token), expires)
        : await saveSession(id, hashToken(token), expires);
    res.cookie(cookieName, token, { ...cookieOptions, maxAge });
    return profile;
}

export async function logout(req: Request, res: Response) {
    const hash = sessionHash(req);
    if (hash) await revokeSession(hash);
    res.clearCookie(cookieName, cookieOptions).json({ signedOut: true });
}
