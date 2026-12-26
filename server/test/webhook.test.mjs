import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, test } from "node:test";
import { temporaryDatabase } from "../testing/database.mjs";

process.env.SHOP_ORIGIN = "http://localhost:5173";
process.env.LIQPAY_PUBLIC_KEY = "sandbox_callback";
process.env.LIQPAY_PRIVATE_KEY = "sandbox_callback_private";
process.env.LIQPAY_WEBHOOK_URL = "https://example.test/api/payments/liqpay/webhook";
const prisma = await temporaryDatabase({ after });
const { default: app } = await import("../src/app.ts");
const server = app.listen(0, "127.0.0.1");
after(() => new Promise(resolve => server.close(resolve)));
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
const category = await prisma.category.create({ data: { name: "Books", slug: "books" } });
const headers = { origin: process.env.SHOP_ORIGIN, "content-type": "application/json" };
const registration = await fetch(base + "/api/customer/register", {
    method: "POST", headers, body: JSON.stringify({ email: "notify@example.test", password: "test-password" }),
});
headers.cookie = registration.headers.get("set-cookie").split(";")[0];

async function orderFixture() {
    const product = await prisma.product.create({ data: {
        name: "Atlas", description: "Test", categoryId: category.id, priceCents: 990, stock: 3,
    } });
    const body = { requestId: randomUUID(), items: [{ productId: product.id, quantity: 2 }] };
    const response = await fetch(base + "/api/customer/orders", { method: "POST", headers, body: JSON.stringify(body) });
    assert.equal(response.status, 200);
    const order = await response.json();
    const event = {
        public_key: "sandbox_callback", action: "pay", currency: "USD",
        amount: "19.80", order_id: order.ref, status: "success",
    };
    async function check(status, stock) {
        assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status, status);
        assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stock, stock);
    }
    return { order, event, check };
}

function signedForm(event) {
    const data = Buffer.from(JSON.stringify(event)).toString("base64");
    const key = process.env.LIQPAY_PRIVATE_KEY;
    return { data, signature: createHash("sha3-256").update(key + data + key).digest("base64") };
}

async function notify(fields) {
    const response = await fetch(base + "/api/payments/liqpay/webhook", {
        method: "POST", body: new URLSearchParams(fields),
    });
    return response.status;
}

test("checkout sends the configured callback address and a signed success completes the reservation", async () => {
    const { order, event, check } = await orderFixture();
    assert.equal(JSON.parse(Buffer.from(order.data, "base64")).server_url, process.env.LIQPAY_WEBHOOK_URL);
    assert.equal(await notify(signedForm(event)), 200);
    await check("PAID", 1);
    assert.equal(await notify(signedForm({ ...event, status: "failure" })), 200);
    await check("PAID", 1);
});

test("concurrent duplicate failures restore stock exactly once", async () => {
    const { event, check } = await orderFixture();
    const failure = signedForm({ ...event, status: "failure", amount: 19.8 });
    assert.deepEqual(await Promise.all([notify(failure), notify(failure)]), [200, 200]);
    await check("FAILED", 3);
    assert.equal(await notify(signedForm(event)), 200);
    await check("FAILED", 3);
});

test("a webhook can finalize checkout before the browser returns", async t => {
    const { order, event, check } = await orderFixture();
    const post = globalThis.fetch;
    const path = base + "/api/customer/orders/" + order.ref;
    const options = { method: "POST", headers, body: "{}" };
    assert.equal((await post(path + "/checkout", options)).status, 200);
    await check("PENDING", 1);
    assert.equal(await notify(signedForm(event)), 200);
    const provider = t.mock.method(globalThis, "fetch", () => assert.fail("already paid"));
    assert.deepEqual(await (await post(path + "/status", options)).json(), { status: "PAID" });
    assert.equal((await post(path + "/checkout", options)).status, 409);
    assert.equal(provider.mock.callCount(), 0);
    await check("PAID", 1);
});

test("a pending notification allows a later terminal event", async () => {
    const { event, check } = await orderFixture();
    assert.equal(await notify(signedForm({ ...event, status: "processing" })), 200);
    await check("PENDING", 1);
    assert.equal(await notify(signedForm({ ...event, status: "sandbox" })), 200);
    await check("PAID", 1);
});

test("missing, damaged or unrelated signatures cannot complete an order", async () => {
    const { order, event, check } = await orderFixture();
    const { data } = signedForm(event);
    assert.equal(await notify({ data }), 400);
    assert.equal(await notify({ data, signature: "invalid" }), 400);
    assert.equal(await notify({ data, signature: order.signature }), 400);
    assert.equal(await notify({ data: order.data, signature: order.signature }), 400);
    const malformed = Buffer.from("not json").toString("base64");
    const key = process.env.LIQPAY_PRIVATE_KEY;
    const signature = createHash("sha3-256").update(key + malformed + key).digest("base64");
    assert.equal(await notify({ data: malformed, signature }), 400);
    await check("PENDING", 1);
});

test("a callback with an unexpected content type or an oversized body is refused", async () => {
    const url = base + "/api/payments/liqpay/webhook";
    const response = await fetch(url, { method: "POST", body: "{}" });
    assert.equal(response.status, 415);
    assert.equal(await notify({ data: "x".repeat(33000), signature: "test" }), 413);
});

test("valid signatures still require the matching shop, operation, order, currency and exact cents", async () => {
    const { event, check } = await orderFixture();
    for (const change of [
        { public_key: "other" }, { action: "hold" }, { order_id: "unknown" },
        { currency: "EUR" }, { amount: "19.79" }, { amount: "19.801" },
    ]) {
        assert.equal(await notify(signedForm({ ...event, ...change })), 400);
        await check("PENDING", 1);
    }
});
