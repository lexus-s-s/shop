import { request, signedRequest, verifyNotification, type Keys } from "./liqpay.js";

export type Payment = {
    ref: string;
    cents: number;
    currency: string;
    description: string;
    resultUrl: string;
};

export type PaymentStatus = "PENDING" | "PAID" | "FAILED";

export function sandboxPayments() {
    const publicKey = process.env.LIQPAY_PUBLIC_KEY;
    const privateKey = process.env.LIQPAY_PRIVATE_KEY;
    if (!publicKey?.startsWith("sandbox_") || !privateKey?.startsWith("sandbox_")) {
        throw Object.assign(new Error("Sandbox keys required"), { status: 503 });
    }
    const keys = { publicKey, privateKey };
    return {
        verifyNotification: (body: unknown) => verifyNotification(keys, body),
        checkout(payment: Payment) {
            return signedRequest(keys, { action: "pay", paytypes: "card", ...paymentFields(payment), result_url: payment.resultUrl });
        },
        async status(payment: Payment): Promise<PaymentStatus> {
            const result = await request(keys, { action: "status", order_id: payment.ref });
            if (result.err_code === "payment_not_found") return "PENDING";
            return readStatus(payment, result);
        },
    };
}

function paymentFields(payment: Payment) {
    const webhook = process.env.LIQPAY_WEBHOOK_URL;
    return {
        ...(webhook ? { server_url: webhook } : {}),
        order_id: payment.ref,
        amount: (payment.cents / 100).toFixed(2),
        currency: payment.currency,
        description: payment.description,
        sandbox: 1,
    };
}

export function matchesPayment(payment: Payment, result: Record<string, unknown>) {
    if (result.order_id !== payment.ref || result.currency !== payment.currency) return false;
    if (typeof result.amount !== "string" && typeof result.amount !== "number") return false;
    const amount = String(result.amount);
    if (!/^\d{1,14}(?:\.\d{1,2})?$/.test(amount)) return false;
    const [whole, fraction = ""] = amount.split(".");
    return Number(whole) * 100 + Number(fraction.padEnd(2, "0")) === payment.cents;
}

export function paymentStatus(status: unknown): PaymentStatus {
    if (status === "sandbox" || status === "success") return "PAID";
    if (status === "failure" || status === "error") return "FAILED";
    return "PENDING";
}

function readStatus(payment: Payment, result: Record<string, unknown>): PaymentStatus {
    if (result.status === "error" && !result.order_id) {
        throw Object.assign(new Error("Provider rejected request"), { status: 502 });
    }
    return matchesPayment(payment, result) ? paymentStatus(result.status) : "PENDING";
}
