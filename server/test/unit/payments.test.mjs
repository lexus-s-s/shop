import assert from "node:assert/strict";
import { test } from "node:test";
import { sandboxPayments } from "../../src/modules/payments/index.ts";

const payment = {
    ref: "order-13", cents: 1234, currency: "USD",
    description: "Fixture", resultUrl: "https://example.test/result",
};
const confirmed = { order_id: payment.ref, currency: "USD", amount: "12.34", status: "success" };
const missing = { status: "error", err_code: "payment_not_found" };

function provider(t, ...responses) {
    const actions = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
        assert.equal(url, "https://www.liqpay.ua/api/request");
        const fields = JSON.parse(Buffer.from(init.body.get("data"), "base64").toString());
        actions.push(fields.action);
        const response = responses.shift();
        if (response instanceof Error) throw response;
        return Response.json(response);
    });
    return actions;
}

// Node runs each test file in its own process.
process.env.LIQPAY_PUBLIC_KEY = "sandbox_public";
process.env.LIQPAY_PRIVATE_KEY = "sandbox_private";
const payments = sandboxPayments();

for (const key of ["LIQPAY_PUBLIC_KEY", "LIQPAY_PRIVATE_KEY"]) {
    test("rejects a non-sandbox " + key, t => {
        const previous = process.env[key];
        t.after(() => { process.env[key] = previous; });
        process.env[key] = "production_fixture";
        assert.throws(sandboxPayments, { status: 503 });
    });
}

test("a missing private key prevents checkout before any provider request", t => {
    const original = process.env.LIQPAY_PRIVATE_KEY;
    t.after(() => { process.env.LIQPAY_PRIVATE_KEY = original; });
    delete process.env.LIQPAY_PRIVATE_KEY;
    const actions = provider(t);
    assert.throws(sandboxPayments, { status: 503 });
    assert.deepEqual(actions, []);
});

test("a numeric response with an omitted trailing zero still matches the exact price", async t => {
    provider(t, { ...confirmed, amount: 12.3 });
    assert.equal(await payments.status({ ...payment, cents: 1230 }), "PAID");
});

test("checkout carries the caller's return URL and exact cents", () => {
    const { data } = payments.checkout({ ...payment, cents: 5 });
    const fields = JSON.parse(Buffer.from(data, "base64").toString());
    assert.equal(fields.amount, "0.05");
    assert.equal(fields.result_url, payment.resultUrl);
    assert.equal(fields.description, payment.description);
    assert.equal(fields.public_key, "sandbox_public");
    assert.equal(fields.sandbox, 1);
});

for (const [label, override] of [
    ["wrong currency", { currency: "EUR" }],
    ["wrong order", { order_id: "other" }],
    ["missing amount", { amount: undefined }],
    ["fractional cents", { amount: "12.341" }],
    ["an array instead of an amount", { amount: [12.34] }],
    ["an amount with a currency suffix", { amount: "12.34 USD" }],
    ["an unresolved provider status", { status: "processing" }],
]) {
    test("leaves payment pending for " + label, async t => {
        provider(t, { ...confirmed, ...override });
        assert.equal(await payments.status(payment), "PENDING");
    });
}

test("a status lookup never initiates a missing payment", async t => {
    const actions = provider(t, missing);
    assert.equal(await payments.status(payment), "PENDING");
    assert.deepEqual(actions, ["status"]);
});

test("checkout creates a signed form without initiating payment", t => {
    const actions = provider(t);
    const { data, signature } = payments.checkout(payment);
    const fields = JSON.parse(Buffer.from(data, "base64"));
    assert.equal(fields.action, "pay");
    assert.equal(fields.version, 7);
    assert.equal(fields.paytypes, "card");
    assert.equal(fields.order_id, payment.ref);
    assert.equal(fields.card_token, undefined);
    assert.ok(signature);
    assert.deepEqual(actions, []);
});

test("a provider error without an order id cannot finalize the payment", async t => {
    provider(t, { status: "error" });
    await assert.rejects(payments.status(payment), { status: 502, message: "Provider rejected request" });
});

test("invalid provider JSON shape reports an upstream error without starting a payment", async t => {
    const actions = provider(t, null);
    await assert.rejects(payments.status(payment), { status: 502, message: "Provider unavailable" });
    assert.deepEqual(actions, ["status"]);
});

test("an interrupted status lookup does not start payment", async t => {
    const actions = provider(t, new Error("Timeout"));
    await assert.rejects(payments.status(payment), { status: 502, message: "Provider unavailable" });
    assert.deepEqual(actions, ["status"]);
});
