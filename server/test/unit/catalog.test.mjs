import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogViewQuerySchema, listProductsQuerySchema } from "../../src/schema/products.schema.ts";

test("the storefront accepts an empty home query without requesting a list", () => {
    assert.deepEqual(catalogViewQuerySchema.parse({}), {});
});

test("normalizes the list and suggestion queries independently", () => {
    const input = { page: "2", categoryId: "3", detail: "7", search: "  book  ", suggest: " map " };
    assert.deepEqual(catalogViewQuerySchema.parse(input), {
        page: 2, categoryId: 3, detail: 7, search: "book", suggest: "map",
    });
});

test("the last page permitted by the storefront offset is inclusive", () => {
    assert.equal(catalogViewQuerySchema.parse({ page: "626" }).page, 626);
    assert.equal(catalogViewQuerySchema.safeParse({ page: "627" }).success, false);
});

test("product and category identifiers must fit the database integer range", () => {
    for (const key of ["categoryId", "detail"]) {
        assert.equal(catalogViewQuerySchema.safeParse({ [key]: "2147483647" }).success, true);
        assert.equal(catalogViewQuerySchema.safeParse({ [key]: "2147483648" }).success, false);
        assert.equal(catalogViewQuerySchema.safeParse({ [key]: "0" }).success, false);
    }
});

test("suggestions reject blank or oversized terms", () => {
    assert.equal(catalogViewQuerySchema.safeParse({ suggest: "  " }).success, false);
    assert.equal(catalogViewQuerySchema.safeParse({ suggest: "a".repeat(101) }).success, false);
});

test("list pagination constrains the offset according to the requested page size", () => {
    assert.equal(listProductsQuerySchema.safeParse({ page: 201, pageSize: 50 }).success, true);
    assert.equal(listProductsQuerySchema.safeParse({ page: 201, pageSize: 51 }).success, false);
});
