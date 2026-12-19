import { createHash } from "node:crypto";

export const shopOrigin = process.env.SHOP_ORIGIN || "http://localhost:5173";

export function sandboxKeys() {
    const publicKey = process.env.LIQPAY_PUBLIC_KEY;
    const privateKey = process.env.LIQPAY_PRIVATE_KEY;
    if (!publicKey?.startsWith("sandbox_") || !privateKey?.startsWith("sandbox_")) {
        throw Object.assign(new Error("Sandbox keys required"), { status: 503 });
    }
    return { publicKey, privateKey };
}

export function signedRequest(fields: Record<string, string | number>) {
    const { publicKey, privateKey } = sandboxKeys();
    const data = Buffer.from(JSON.stringify({ ...fields, version: 7, public_key: publicKey })).toString("base64");
    const signature = createHash("sha3-256").update(privateKey + data + privateKey).digest("base64");
    return { data, signature };
}

export function checkout(ref: string, cents: number) {
    return signedRequest({
        action: "pay", amount: (cents / 100).toFixed(2), currency: "USD", order_id: ref,
        description: "VoltMarket sandbox order", sandbox: 1,
        result_url: shopOrigin + "/?payment=" + ref,
    });
}

async function request(fields: Record<string, string | number>) {
    const body = new URLSearchParams(signedRequest(fields));
    try {
        const reply = await fetch("https://www.liqpay.ua/api/request", {
            method: "POST", body, signal: AbortSignal.timeout(10000), redirect: "error",
        });
        if (reply.ok) return await reply.json();
    } catch {
        // A timeout may occur after LiqPay accepted the order. Keep its reference for retry.
    }
    throw Object.assign(new Error("Provider unavailable"), { status: 502 });
}

export async function paymentState(ref: string, cents: number, pay = false) {
    let result = await request({ action: "status", order_id: ref });
    if (result.err_code === "payment_not_found") {
        if (!pay) return "PENDING";
        result = await request({
            action: "paytoken", order_id: ref, card_token: "sandbox_token", sandbox: 1,
            amount: (cents / 100).toFixed(2), currency: "USD", description: "VoltMarket sandbox order",
        });
        if (result.status === "error") {
            // Resolve a concurrent submission by checking the same order at the provider.
            result = await request({ action: "status", order_id: ref });
        }
    }
    if (result.status === "error" && !result.order_id) {
        throw Object.assign(new Error("Provider rejected request"), { status: 502 });
    }
    if (result.order_id !== ref || result.currency !== "USD" ||
        Number(result.amount).toFixed(2) !== (cents / 100).toFixed(2)) return "PENDING";
    if (result.status === "sandbox" || result.status === "success") return "PAID";
    if (result.status === "failure" || result.status === "error") return "FAILED";
    return "PENDING";
}
