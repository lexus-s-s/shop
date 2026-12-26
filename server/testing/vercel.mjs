import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";

// Exercise the compiled entry without tsx, local secrets or a live database.
Object.assign(process.env, {
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_PROJECT_PRODUCTION_URL: "shop.example.test",
    VERCEL_URL: "build.example.test",
    SHOP_ORIGIN: "",
    DATABASE_URL: "libsql://db.example.test",
    TURSO_AUTH_TOKEN: "test-only",
    DEMO_ENABLED: "true",
    GOOGLE_CLIENT_ID: "",
});

test("Vercel entry exports Express and trusts only the configured production origin", async t => {
    const { default: app } = await import("../../api/shop.mjs");
    const server = createServer(app).listen(0, "127.0.0.1");
    t.after(() => new Promise(resolve => server.close(resolve)));
    await once(server, "listening");
    const api = "http://127.0.0.1:" + server.address().port + "/api";
    assert.deepEqual(await (await fetch(api + "/health")).json(), { status: "ok" });
    const config = await fetch(api + "/customer/config");
    assert.deepEqual(await config.json(), { demoEnabled: true, clientId: null });
    const logout = origin => fetch(api + "/customer/logout", {
        method: "POST", headers: { origin, "content-type": "application/json" }, body: "{}",
    });
    assert.equal((await logout("https://build.example.test")).status, 403);
    const result = await logout("https://shop.example.test");
    assert.equal(result.status, 200);
    assert.match(result.headers.get("set-cookie"), /Secure/);
});

test("Vercel rejects file databases and missing Turso tokens", async () => {
    process.env.DATABASE_URL = "file:./local.db";
    await assert.rejects(import("../dist/server/src/lib/prisma.js?local"), /libsql:/);
    process.env.DATABASE_URL = "libsql://db.example.test";
    process.env.TURSO_AUTH_TOKEN = "";
    await assert.rejects(import("../dist/server/src/lib/prisma.js?missing-token"), /TURSO_AUTH_TOKEN/);
});
