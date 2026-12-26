import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { temporaryDatabase } from "../testing/database.mjs";

test("shop API", async t => {
    process.env.SHOP_ORIGIN = "http://localhost:5173";
    process.env.DEMO_ENABLED = "false";
    const prisma = await temporaryDatabase(t);
    let server;
    try {
        const category = await prisma.category.create({ data: { name: "Books", slug: "books" } });
        const product = await prisma.product.create({ data: {
            name: "Atlas", description: "World atlas", stock: 2, priceCents: 990,
            categoryId: category.id,
        } });
        const { default: app } = await import("../src/app.ts");
        server = app.listen(0, "127.0.0.1");
        await once(server, "listening");
        const url = `http://127.0.0.1:${server.address().port}/api/products`;
        const response = await fetch(url);
        assert.equal(response.status, 200);
        assert.match(response.headers.get("content-type"), /application\/json/);
        const catalog = await response.json();
        assert.deepEqual(catalog, {
            items: [{
                id: product.id, name: "Atlas", description: "World atlas",
                priceCents: 990, stock: 2, imageUrl: null, categoryId: category.id,
                createdAt: product.createdAt.toISOString(), updatedAt: product.updatedAt.toISOString(),
            }],
            total: 1, page: 1, pageSize: 20,
        });
        const child = await prisma.category.create({ data: {
            name: "Maps", slug: "maps", parentId: category.id,
        } });
        const other = await prisma.category.create({ data: { name: "Games", slug: "games" } });
        const map = await prisma.product.create({ data: {
            name: "City Map", description: "Roads", priceCents: 250, categoryId: child.id,
        } });
        await prisma.product.create({ data: {
            name: "Chess", description: "Board game", priceCents: 500, categoryId: other.id,
        } });

        const send = customerRequests(url);
        await t.test("disabled demo access does not issue sessions", async () => {
            assert.equal((await (await send("config")).json()).demoEnabled, false);
            const response = await send("demo", {});
            assert.equal(response.status, 404);
            assert.equal(response.headers.has("set-cookie"), false);
        });
        await t.test("API responses allow the storefront origin and protect customer data", async () => {
            const profile = await send("me");
            assert.equal(profile.headers.get("access-control-allow-origin"), process.env.SHOP_ORIGIN);
            assert.equal(profile.headers.get("cache-control"), "no-store");
            assert.equal(profile.headers.get("x-content-type-options"), "nosniff");
            assert.equal(profile.headers.get("x-frame-options"), "DENY");
            assert.equal(profile.headers.has("x-powered-by"), false);
            const external = await fetch(url, { headers: { origin: "https://other.example.test" } });
            assert.equal(external.headers.has("access-control-allow-origin"), false);
        });
        await t.test("the password attempt budget follows the normalized address", async () => {
            const email = "limits@example.test";
            for (let attempt = 0; attempt < 8; attempt++) {
                assert.equal((await send("login", { email })).status, 400);
            }
            const limited = await send("register", { email: email.toUpperCase(), password: "test-password" });
            assert.equal(limited.status, 429);
            assert.ok(Number(limited.headers.get("retry-after")) > 0);
            assert.equal(limited.headers.has("set-cookie"), false);
            assert.equal(await prisma.user.count({ where: { email } }), 0);
        });
        await t.test("customer writes require the shop origin and JSON before touching accounts", async () => {
            const endpoint = new URL("/api/customer/register", url);
            const email = "guard@example.test";
            const body = JSON.stringify({ email, password: "test-password" });
            for (const headers of [
                { "content-type": "application/json" },
                { origin: "https://other.example.test", "content-type": "application/json" },
                { origin: process.env.SHOP_ORIGIN, "content-type": "text/plain" },
            ]) {
                const result = await fetch(endpoint, { method: "POST", headers, body });
                assert.equal(result.status, 403);
                assert.equal(result.headers.has("set-cookie"), false);
            }
            assert.equal(await prisma.user.count({ where: { email } }), 0);
        });
        await t.test("expired and ambiguous sessions cannot read or change orders", async () => {
            const registration = await send("register", { email: "expired@example.test", password: "fixture-password" });
            const cookie = registration.headers.get("set-cookie").split(";")[0];
            const { id } = await registration.json();
            const invalid = "volt_session=" + "0".repeat(64);
            for (const value of [invalid, "volt_session=invalid", cookie + "; " + invalid, invalid + "; " + cookie]) {
                assert.equal(await (await send("me", undefined, value)).json(), null);
                assert.equal((await send("orders", undefined, value)).status, 401);
            }
            assert.equal((await send("orders", undefined, cookie)).status, 200);
            await prisma.user.update({ where: { id }, data: { sessionUntil: new Date(0) } });
            assert.equal(await (await send("me", undefined, cookie)).json(), null);
            assert.equal((await send("orders", undefined, cookie)).status, 401);
            assert.equal((await send("orders", {}, cookie)).status, 401);
            assert.equal((await send("orders/test/status", {}, cookie)).status, 401);
            assert.equal((await send("orders/test/checkout", {}, cookie)).status, 401);
        });
        await t.test("customer login, sandbox checkout, amount and ownership", t =>
            testCheckout(t, send, prisma, product));
        await t.test("Google sign-in creates a customer session and keeps local accounts separate", t =>
            testGoogleLogin(t, url));
        await t.test("stock reservation rolls back and a declined payment releases stock once", t =>
            testReservation(t, send, prisma, product));

        const cases = [
            ["substring search", "search=ty%20Ma", [map.id], 1, 1, 20],
            ["empty search result", "search=missing", [], 0, 1, 20],
            ["second page", "page=2&pageSize=1", [map.id], 3, 2, 1],
            ["category includes descendants", `categoryId=${category.id}`, [product.id, map.id], 2, 1, 20],
        ];
        await t.test("one storefront response includes the list, suggestions and open product", async () => {
            const response = await fetch(`${url}/view?page=1&categoryId=${category.id}&suggest=Map&detail=${map.id}`);
            assert.equal(response.status, 200);
            const view = await response.json();
            assert.equal(view.categories.length, 3);
            assert.equal(view.featured.length, 3);
            assert.deepEqual(view.catalog.items.map(item => item.id), [product.id, map.id]);
            assert.deepEqual(view.suggestions.items, [view.item]);
            assert.equal(view.item.id, map.id);
            const home = await (await fetch(`${url}/view`)).json();
            assert.deepEqual(home, { ...view, catalog: null, suggestions: null, item: null });
            const leaf = await (await fetch(`${url}/view?page=1&categoryId=${child.id}`)).json();
            assert.deepEqual(leaf.catalog, { items: [view.item], total: 1 });
        });
        await t.test("product details match the public catalog fields", async () => {
            const result = await fetch(`${url}/${product.id}`);
            assert.equal(result.status, 200);
            assert.deepEqual(await result.json(), catalog.items[0]);
        });
        await t.test("missing product", async () => {
            const result = await fetch(`${url}/2147483647`);
            assert.equal(result.status, 404);
        });
        for (const id of ["0", "-1", "1.5", "abc", "1e2", "2147483648"]) {
            await t.test(`invalid product ID: ${id}`, async () => {
                assert.equal((await fetch(`${url}/${id}`)).status, 400);
            });
        }
        await t.test("categories include menu fields and parent links", async () => {
            const result = await fetch(new URL("/api/categories", url));
            assert.equal(result.status, 200);
            assert.deepEqual(await result.json(), [
                { id: category.id, name: "Books", slug: "books", parentId: null },
                { id: child.id, name: "Maps", slug: "maps", parentId: category.id },
                { id: other.id, name: "Games", slug: "games", parentId: null },
            ]);
        });
        for (const [label, query, ids, total, page, pageSize] of cases) {
            await t.test(label, async () => {
                const result = await fetch(`${url}?${query}`);
                assert.equal(result.status, 200);
                const body = await result.json();
                assert.deepEqual({ ...body, items: body.items.map(item => item.id) },
                    { items: ids, total, page, pageSize });
            });
        }
        for (const query of ["page=0", "pageSize=101", "categoryId=abc", "categoryId=2147483648", "search=%20", "page=102&pageSize=100"]) {
            await t.test(`invalid query: ${query}`, async () => {
                const result = await fetch(`${url}?${query}`);
                assert.equal(result.status, 400);
            });
        }
        await t.test("featured products include one public product per populated category", async () => {
            await prisma.product.create({ data: {
                name: "Another book", description: "New", priceCents: 800, categoryId: category.id,
            } });
            const result = await fetch(`${url}/featured`);
            assert.equal(result.status, 200);
            const { items } = await result.json();
            assert.deepEqual(items.map(item => item.categoryId), [category.id, child.id, other.id]);
            assert.deepEqual(items[0], catalog.items[0]);
        });
    } finally {
        if (server?.listening) await new Promise(resolve => server.close(resolve));
    }
});

function customerRequests(url) {
    const base = url.replace(/products$/, "customer/");
    return (path, body, cookie = "") => fetch(base + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:5173", cookie },
        body: JSON.stringify(body),
    });
}

function sandboxCredentials(t) {
    const keys = { LIQPAY_PUBLIC_KEY: "sandbox_fixture", LIQPAY_PRIVATE_KEY: "sandbox_fixture_private" };
    for (const [key, value] of Object.entries(keys)) {
        const previous = process.env[key];
        process.env[key] = value;
        t.after(() => {
            if (previous === undefined) delete process.env[key];
            else process.env[key] = previous;
        });
    }
}

async function testCheckout(t, send, prisma, product) {
    sandboxCredentials(t);
    const creds = { email: "buyer@example.test", password: "fixture-password" };
    assert.equal((await send("orders", {})).status, 401);
    const unknown = await send("login", creds);
    assert.equal(unknown.status, 401);
    assert.deepEqual(await unknown.json(), { code: "INVALID_CREDENTIALS" });
    const registered = await send("register", creds);
    assert.equal(registered.status, 200);
    assert.equal((await registered.json()).name, "buyer");
    const invalid = await send("login", { ...creds, password: "wrong-password" });
    assert.equal(invalid.status, 401);
    assert.equal((await invalid.json()).code, "INVALID_CREDENTIALS");
    const login = await send("login", creds);
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const previousCookie = registered.headers.get("set-cookie").split(";")[0];
    assert.equal((await send("logout", {}, previousCookie)).status, 200);
    assert.equal((await send("orders", {}, previousCookie)).status, 401);
    const payload = { requestId: crypto.randomUUID(), items: [{ productId: product.id, quantity: 1 }], amount: 1 };
    process.env.LIQPAY_PUBLIC_KEY = "";
    const log = t.mock.method(console, "error", () => {});
    try {
        assert.equal((await send("orders", payload, cookie)).status, 503);
        assert.deepEqual(log.mock.calls.map(call => call.arguments), [["POST", "/api/customer/orders", "Error"]]);
    } finally {
        log.mock.restore();
    }
    assert.equal(await prisma.order.count(), 0);
    assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stock, product.stock);
    process.env.LIQPAY_PUBLIC_KEY = "sandbox_fixture";
    const result = await send("orders", payload, cookie);
    assert.equal(result.status, 200);
    const { data, signature, ref, cents, id } = await result.json();
    const fields = JSON.parse(Buffer.from(data, "base64").toString());
    assert.equal(ref, fields.order_id);
    assert.equal(cents, 990);
    assert.equal(fields.currency, "USD");
    assert.equal(fields.amount, "9.90");
    assert.equal(fields.sandbox, 1);
    assert.equal(typeof signature, "string");
    assert.equal((await send("orders", payload, cookie)).status, 200);
    const changed = { ...payload, items: [{ productId: product.id, quantity: 2 }] };
    assert.equal((await send("orders", changed, cookie)).status, 409);
    assert.equal(await prisma.order.count(), 1);
    assert.equal((await prisma.product.findUnique({ where: { id: product.id } })).stock, 1);
    const other = await send("register", { ...creds, email: "second@example.test", name: "Other" });
    const otherCookie = other.headers.get("set-cookie").split(";")[0];
    assert.deepEqual(await (await send("orders", undefined, otherCookie)).json(), []);
    const statusPath = "orders/" + fields.order_id + "/status";
    assert.equal((await send(statusPath, {}, otherCookie)).status, 404);
    const originalFetch = globalThis.fetch;
    let amount = "0.01";
    try {
        globalThis.fetch = (target, init) => target === "https://www.liqpay.ua/api/request"
            ? Promise.resolve(Response.json({ order_id: fields.order_id, amount, currency: "USD", status: "sandbox" }))
            : originalFetch(target, init);
        assert.equal((await (await send(statusPath, {}, cookie)).json()).status, "PENDING");
        amount = "9.90";
        const checkout = "orders/" + ref + "/checkout";
        assert.equal((await send(checkout, {}, otherCookie)).status, 404);
        assert.deepEqual(await (await send(checkout, {}, cookie)).json(), { data, signature });
        assert.equal((await send("orders/" + ref + "/sandbox-pay", {}, cookie)).status, 404);
        assert.equal((await (await send(statusPath, {}, cookie)).json()).status, "PAID");
        assert.equal((await send(checkout, {}, cookie)).status, 409);
        assert.deepEqual(await (await send("orders", undefined, cookie)).json(), [{ id, ref, cents, status: "PAID" }]);
        assert.equal((await send("orders", payload, cookie)).status, 409);
    } finally { globalThis.fetch = originalFetch; }
    assert.equal((await send("logout", {}, cookie)).status, 200);
    assert.equal((await send("orders", payload, cookie)).status, 401);
    await prisma.product.update({ where: { id: product.id }, data: { stock: product.stock, updatedAt: product.updatedAt } });
}

async function testGoogleLogin(t, url) {
    const { OAuth2Client } = await import("google-auth-library");
    const original = process.env.GOOGLE_CLIENT_ID;
    process.env.GOOGLE_CLIENT_ID = "client-for-tests";
    t.after(() => {
        if (original === undefined) delete process.env.GOOGLE_CLIENT_ID;
        else process.env.GOOGLE_CLIENT_ID = original;
    });
    const base = url.replace(/products$/, "customer/");
    assert.deepEqual(await (await fetch(base + "google/config")).json(), { clientId: "client-for-tests" });
    let email = "buyer@example.test";
    const verify = t.mock.method(OAuth2Client.prototype, "verifyIdToken", async ({ audience, idToken }) => {
        assert.equal(audience, "client-for-tests");
        if (idToken === "unverified") return { getPayload: () => ({ email, email_verified: false, sub: "unverified" }) };
        if (idToken === "missing-sub") return { getPayload: () => ({ email, email_verified: true }) };
        if (idToken !== "test-token") throw new Error("Invalid");
        return { getPayload: () => ({ email, email_verified: true, sub: "google-test-id" }) };
    });
    const signIn = credential => fetch(base + "google", { method: "POST",
        headers: { origin: "http://localhost:5173", "Content-Type": "application/json" },
        body: JSON.stringify({ credential }) });
    assert.equal((await signIn("")).status, 400);
    for (const token of ["invalid", "unverified", "missing-sub"]) {
        const response = await signIn(token);
        assert.equal(response.status, 401);
        assert.equal(response.headers.has("set-cookie"), false);
    }
    assert.equal((await signIn("test-token")).status, 409);
    email = "google@example.test";
    const success = await signIn("test-token");
    assert.equal(success.status, 200);
    const account = await success.json();
    const me = await fetch(base + "me", { headers: { cookie: success.headers.get("set-cookie").split(";")[0] } });
    assert.deepEqual(await me.json(), account);
    assert.deepEqual(await (await signIn("test-token")).json(), account);
    assert.equal(verify.mock.callCount(), 6);

    const redirect = (csrf, cookie, credential = "test-token") => fetch(base + "google/redirect", {
        method: "POST", redirect: "manual",
        headers: { cookie, origin: "https://accounts.google.com" },
        body: new URLSearchParams({ credential, g_csrf_token: csrf }),
    });
    for (const cookie of ["", "g_csrf_token=wrong", "g_csrf_token=abc; g_csrf_token=abc"]) {
        const response = await redirect("abc", cookie);
        assert.equal(response.status, 303);
        assert.equal(response.headers.get("location"), "/#google=failed");
        assert.equal(response.headers.has("set-cookie"), false);
    }
    assert.equal(verify.mock.callCount(), 6);
    const failed = await redirect("abc", "g_csrf_token=abc", "unverified");
    assert.equal(failed.headers.get("location"), "/#google=failed");
    assert.equal(failed.headers.has("set-cookie"), false);
    const mobile = await redirect("abc", "other=x; g_csrf_token=abc");
    assert.equal(mobile.status, 303);
    assert.equal(mobile.headers.get("location"), "/#google=success");
    const cookie = mobile.headers.get("set-cookie").split(";")[0];
    const restored = await fetch(base + "me", { headers: { cookie } });
    assert.deepEqual(await restored.json(), account);
}

async function testReservation(t, send, prisma, product) {
    sandboxCredentials(t);
    const registered = await send("register", { email: "stock@example.test", password: "fixture-password" });
    const cookie = registered.headers.get("set-cookie").split(";")[0];
    const stock = async () => (await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stock;
    const item = { productId: product.id, quantity: 1 };
    const create = items => send("orders", { requestId: crypto.randomUUID(), items }, cookie);

    assert.equal((await create([item, item])).status, 400);
    assert.equal((await create([item, { productId: 2147483647, quantity: 1 }])).status, 409);
    assert.equal(await stock(), product.stock);

    const { ref, cents, data, signature } = await (await create([item])).json();
    assert.equal(await stock(), product.stock - 1);
    const action = operation => send("orders/" + ref + "/" + operation, {}, cookie);
    assert.deepEqual(await (await action("checkout")).json(), { data, signature });

    const originalFetch = globalThis.fetch;
    t.mock.method(globalThis, "fetch", (target, init) => {
        if (target !== "https://www.liqpay.ua/api/request") return originalFetch(target, init);
        return Promise.resolve(Response.json({ order_id: ref, currency: "USD", amount: cents / 100, status: "failure" }));
    });
    for (let attempt = 0; attempt < 2; attempt++) {
        assert.deepEqual(await (await action("status")).json(), { status: "FAILED" });
        assert.equal(await stock(), product.stock);
    }
    assert.equal((await action("checkout")).status, 409);
    await prisma.product.update({ where: { id: product.id }, data: { updatedAt: product.updatedAt } });
}
