import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";

test("GET /api/products contract", async t => {
    const dir = await mkdtemp(join(tmpdir(), "shop-catalog-"));
    const previousUrl = process.env.DATABASE_URL;
    const databasePath = join(dir, "catalog.db");
    process.env.DATABASE_URL = `file:${databasePath}`;
    let server;
    let prisma;
    try {
        const database = new DatabaseSync(databasePath);
        try {
            const migrations = await readdir("prisma/migrations", { withFileTypes: true });
            const names = migrations.filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
            for (const name of names) {
                database.exec(await readFile(join("prisma/migrations", name, "migration.sql"), "utf8"));
            }
        } finally {
            database.close();
        }
        ({ prisma } = await import("../src/lib/prisma.ts"));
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

        await t.test("customer login, sandbox checkout, amount and ownership", async () => {
            const base = url.replace(/products$/, "customer/");
            const send = (path, body, cookie = "") => fetch(base + path, {
                method: "POST", headers: { "Content-Type": "application/json", origin: "http://localhost:5173", cookie },
                body: JSON.stringify(body),
            });
            const creds = { email: "buyer@example.test", password: "fixture-password" };
            assert.equal((await send("orders", {})).status, 401);
            const unknown = await send("login", creds);
            assert.equal(unknown.status, 401);
            assert.equal((await unknown.json()).code, "REGISTRATION_REQUIRED");
            const registered = await send("register", creds);
            assert.equal(registered.status, 200);
            assert.equal((await registered.json()).name, "buyer");
            const invalid = await send("login", { ...creds, password: "wrong-password" });
            assert.equal(invalid.status, 401);
            assert.equal((await invalid.json()).code, "INVALID_CREDENTIALS");
            const login = await send("login", creds);
            const cookie = login.headers.get("set-cookie").split(";")[0];
            const payload = { requestId: crypto.randomUUID(), items: [{ productId: product.id, quantity: 1 }], amount: 1 };
            process.env.LIQPAY_PUBLIC_KEY = "";
            assert.equal((await send("orders", payload, cookie)).status, 503);
            process.env.LIQPAY_PUBLIC_KEY = "sandbox_fixture";
            process.env.LIQPAY_PRIVATE_KEY = "sandbox_fixture_private";
            const result = await send("orders", payload, cookie);
            assert.equal(result.status, 200);
            const { data, signature, ref, cents } = await result.json();
            const fields = JSON.parse(Buffer.from(data, "base64").toString());
            assert.equal(ref, fields.order_id);
            assert.equal(cents, 990);
            assert.equal(fields.currency, "USD");
            assert.equal(fields.amount, "9.90");
            assert.equal(fields.sandbox, 1);
            assert.equal(typeof signature, "string");
            assert.equal((await send("orders", payload, cookie)).status, 200);
            assert.equal(await prisma.order.count(), 1);
            assert.equal((await prisma.product.findUnique({ where: { id: product.id } })).stock, 1);
            const other = await send("register", { ...creds, email: "second@example.test", name: "Other" });
            const statusPath = "orders/" + fields.order_id + "/status";
            assert.equal((await send(statusPath, {}, other.headers.get("set-cookie").split(";")[0])).status, 404);
            const originalFetch = globalThis.fetch;
            let amount = "0.01";
            try {
                globalThis.fetch = (target, init) => target === "https://www.liqpay.ua/api/request"
                    ? Promise.resolve(Response.json({ order_id: fields.order_id, amount, currency: "USD", status: "sandbox" }))
                    : originalFetch(target, init);
                assert.equal((await (await send(statusPath, {}, cookie)).json()).status, "PENDING");
                amount = "9.90";
                const payPath = "orders/" + ref + "/sandbox-pay";
                const actions = [];
                globalThis.fetch = async (target, init) => {
                    if (target !== "https://www.liqpay.ua/api/request") return originalFetch(target, init);
                    const params = JSON.parse(Buffer.from(init.body.get("data"), "base64").toString());
                    actions.push(params.action);
                    if (params.action === "status") return Response.json({ status: "error", err_code: "payment_not_found" });
                    assert.equal(params.card_token, "sandbox_token");
                    assert.equal(params.amount, "9.90");
                    assert.equal(params.currency, "USD");
                    return Response.json({ order_id: params.order_id, amount, currency: "USD", status: "sandbox" });
                };
                assert.equal((await send(payPath, {}, other.headers.get("set-cookie").split(";")[0])).status, 404);
                assert.equal((await (await send(payPath, {}, cookie)).json()).status, "PAID");
                assert.equal((await (await send(payPath, {}, cookie)).json()).status, "PAID");
                assert.deepEqual(actions, ["status", "paytoken"]);
            } finally { globalThis.fetch = originalFetch; }
            assert.equal((await send("logout", {}, cookie)).status, 200);
            assert.equal((await send("orders", payload, cookie)).status, 401);
            await prisma.product.update({ where: { id: product.id }, data: { stock: product.stock, updatedAt: product.updatedAt } });
        });
        await t.test("Google sign-in creates a customer session and keeps local accounts separate", async t => {
            const { OAuth2Client } = await import("google-auth-library");
            const original = process.env.GOOGLE_CLIENT_ID;
            process.env.GOOGLE_CLIENT_ID = "client-for-tests";
            t.after(() => {
                if (original === undefined) delete process.env.GOOGLE_CLIENT_ID;
                else process.env.GOOGLE_CLIENT_ID = original;
            });
            const base = url.replace(/products$/, "customer/");
            let email = "buyer@example.test";
            const verify = t.mock.method(OAuth2Client.prototype, "verifyIdToken", async ({ audience, idToken }) => {
                assert.equal(audience, "client-for-tests");
                if (idToken !== "test-token") throw new Error("Invalid");
                return { getPayload: () => ({ email, email_verified: true, sub: "google-test-id" }) };
            });
            const signIn = credential => fetch(base + "google", { method: "POST",
                headers: { origin: "http://localhost:5173", "Content-Type": "application/json" },
                body: JSON.stringify({ credential }) });
            assert.equal((await signIn("invalid")).status, 401);
            assert.equal((await signIn("test-token")).status, 409);
            email = "google@example.test";
            const success = await signIn("test-token");
            assert.equal(success.status, 200);
            const account = await success.json();
            const me = await fetch(base + "me", { headers: { cookie: success.headers.get("set-cookie").split(";")[0] } });
            assert.deepEqual(await me.json(), account);
            assert.deepEqual(await (await signIn("test-token")).json(), account);
            assert.equal(verify.mock.callCount(), 4);
        });
        const cases = [
            ["substring search", "search=ty%20Ma", [map.id], 1, 1, 20],
            ["empty search result", "search=missing", [], 0, 1, 20],
            ["second page", "page=2&pageSize=1", [map.id], 3, 2, 1],
            ["category includes descendants", `categoryId=${category.id}`, [product.id, map.id], 2, 1, 20],
        ];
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
        for (const query of ["page=0", "pageSize=101", "categoryId=abc", "search=%20", "page=102&pageSize=100"]) {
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
        await prisma?.$disconnect();
        if (previousUrl === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = previousUrl;
        await rm(dir, { recursive: true, force: true });
    }
});
