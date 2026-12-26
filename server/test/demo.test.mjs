import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { temporaryDatabase } from "../testing/database.mjs";

test("demo customers have private temporary orders and never reserve or release stock", async t => {
    process.env.SHOP_ORIGIN = "https://store.example.test";
    process.env.DEMO_ENABLED = "true";
    process.env.LIQPAY_PUBLIC_KEY = "sandbox_demo";
    process.env.LIQPAY_PRIVATE_KEY = "sandbox_demo_test";
    const prisma = await temporaryDatabase(t);
    const { default: app } = await import("../src/app.ts");
    const server = app.listen(0, "127.0.0.1");
    t.after(() => new Promise(resolve => server.close(resolve)));
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port + "/api/customer/";
    const send = (path, cookie = "", body) => fetch(base + path, {
        method: body ? "POST" : "GET",
        headers: { origin: process.env.SHOP_ORIGIN, "content-type": "application/json", cookie },
        body: JSON.stringify(body),
    });
    async function login() {
        const response = await send("demo", "", {});
        assert.equal(response.status, 200);
        const cookie = response.headers.get("set-cookie");
        assert.match(cookie, /HttpOnly/);
        assert.match(cookie, /Secure/);
        assert.match(cookie, /Max-Age=3600/);
        const profile = await response.json();
        assert.equal(profile.role, "DEMO");
        assert.equal("passwordHash" in profile, false);
        return { cookie: cookie.split(";")[0], profile };
    }

    const product = await prisma.product.create({ data: {
        name: "Atlas", description: "Demo", priceCents: 990, stock: 1,
        category: { create: { name: "Books", slug: "books" } },
    } });
    const first = await login();
    const second = await login();
    assert.notEqual(first.profile.id, second.profile.id);
    assert.deepEqual(await (await send("me", first.cookie)).json(), first.profile);
    const items = [{ productId: product.id, quantity: 2 }];
    const body = { requestId: crypto.randomUUID(), items };
    assert.equal((await send("orders", first.cookie, body)).status, 409);
    items[0].quantity = 1;
    const order = await (await send("orders", first.cookie, body)).json();
    assert.equal(order.cents, 990);
    assert.deepEqual(await (await send("orders", second.cookie)).json(), []);
    const path = "orders/" + order.ref + "/status";
    assert.equal((await send(path, second.cookie, {})).status, 404);
    const stock = async () => (await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stock;
    assert.equal(await stock(), 1);
    const original = globalThis.fetch;
    t.mock.method(globalThis, "fetch", (url, options) => {
        if (url.startsWith(base)) return original(url, options);
        assert.equal(url, "https://www.liqpay.ua/api/request");
        return Response.json({ order_id: order.ref, status: "failure", currency: "USD", amount: "9.90" });
    });
    assert.deepEqual(await (await send(path, first.cookie, {})).json(), { status: "FAILED" });
    assert.equal(await stock(), 1);
    assert.equal((await send("logout", first.cookie, {})).status, 200);
    assert.equal((await send("orders", first.cookie)).status, 401);
    await login();
    assert.equal(await prisma.user.findUnique({ where: { id: first.profile.id } }), null);
    assert.equal(await prisma.order.count(), 0);
    assert.deepEqual(await (await send("me", second.cookie)).json(), second.profile);
});
