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
