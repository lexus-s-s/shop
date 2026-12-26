import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { OAuth2Client } from "google-auth-library";
import { findPasswordAccount, getOrCreateGoogleAccount, registerAccount } from "../users/index.js";

const derive = promisify(scrypt);
const google = new OAuth2Client();

export async function register(email: string, password: string, name?: string) {
    const salt = randomBytes(16).toString("hex");
    const key = await derive(password, salt, 64) as Buffer;
    return registerAccount(email, salt + ":" + key.toString("hex"), name);
}

export async function authenticatePassword(email: string, password: string) {
    const user = await findPasswordAccount(email);
    const [salt, stored] = user?.passwordHash.split(":") ?? [];
    const key = await derive(password, salt || "unknown-login", 64) as Buffer;
    const expected = Buffer.from(stored || "", "hex");
    if (user?.role !== "CUSTOMER" || expected.length !== key.length || !timingSafeEqual(expected, key)) {
        return { code: "INVALID_CREDENTIALS" } as const;
    }
    return { id: user.id };
}

export async function authenticateGoogle(idToken: string, audience: string) {
    const ticket = await google.verifyIdToken({ idToken, audience }).catch(() => null);
    const identity = ticket?.getPayload();
    if (!identity?.sub || identity.email_verified !== true || !identity.email) return { error: "INVALID_IDENTITY" } as const;
    const account = await getOrCreateGoogleAccount(identity.sub, identity.email.toLowerCase(), identity.name);
    if (!account) return { error: "EMAIL_TAKEN" } as const;
    if (account.role !== "CUSTOMER") return { error: "FORBIDDEN" } as const;
    return { id: account.id };
}
