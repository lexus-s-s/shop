import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export type Keys = { publicKey: string; privateKey: string };
type Fields = Record<string, string | number>;

function sign(privateKey: string, data: string) {
    return createHash("sha3-256").update(privateKey + data + privateKey).digest("base64");
}

export function signedRequest({ publicKey, privateKey }: Keys, fields: Fields) {
    const data = Buffer.from(JSON.stringify({ ...fields, version: 7, public_key: publicKey })).toString("base64");
    return { data, signature: sign(privateKey, data) };
}

const envelope = z.object({ data: z.base64().min(1), signature: z.string() });
const notification = z.object({
    public_key: z.string(),
    order_id: z.string().min(1).max(255),
    action: z.enum(["pay", "paytoken"]),
    status: z.string().min(1),
    amount: z.union([z.string(), z.number()]),
    currency: z.string(),
});

export function verifyNotification(keys: Keys, body: unknown) {
    const input = envelope.safeParse(body);
    if (!input.success) return null;
    const { data, signature } = input.data;
    const expected = Buffer.from(sign(keys.privateKey, data));
    const received = Buffer.from(signature);
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
    try {
        const result = notification.safeParse(JSON.parse(Buffer.from(data, "base64").toString("utf8")));
        if (result.success && result.data.public_key === keys.publicKey) return result.data;
    } catch {
        return null;
    }
    return null;
}

export async function request(keys: Keys, fields: Fields) {
    const body = new URLSearchParams(signedRequest(keys, fields));
    try {
        const reply = await fetch("https://www.liqpay.ua/api/request", {
            method: "POST", body, signal: AbortSignal.timeout(10000), redirect: "error",
        });
        if (reply.ok) return z.record(z.string(), z.unknown()).parse(await reply.json());
    } catch {
        // A timeout may occur after LiqPay accepted the order. Keep its reference for retry.
    }
    throw Object.assign(new Error("Provider unavailable"), { status: 502 });
}
