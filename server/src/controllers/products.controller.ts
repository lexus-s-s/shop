import getProducts, { getFeaturedProducts, getLeafProducts, getProductById } from "../services/products.service.js";
import { getCategories } from "../services/categories.service.js";
import type { Request, Response } from "express";
import { catalogViewQuerySchema, listProductsQuerySchema } from "../schema/products.schema.js";

export async function getCatalogView(req: Request, res: Response) {
    const parsed = catalogViewQuerySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json(parsed.error.issues);
    const { page, categoryId, search, suggest, detail } = parsed.data;
    const categories = await getCategories();
    const isLeaf = categoryId !== undefined && !categories.some(category => category.parentId === categoryId);
    const [featured, catalog, suggestions, item] = await Promise.all([
        getFeaturedProducts(),
        page === undefined ? null : isLeaf ? getLeafProducts(categoryId)
            : getProducts(page, 16, search, categoryId, categories),
        suggest ? getProducts(1, 6, suggest, undefined) : null,
        detail ? getProductById(detail) : null,
    ]);
    res.json({ categories, featured, catalog, suggestions, item });
}

export async function listFeaturedProducts(_req: Request, res: Response) {
    res.json({ items: await getFeaturedProducts() });
}

export async function getProduct(req: Request, res: Response) {
    const rawId = req.params.id;
    const id = Number(rawId);
    if (typeof rawId !== "string" || !/^\d+$/.test(rawId) || id < 1 || id > 2_147_483_647) {
        return res.status(400).json({ error: "Invalid product ID" });
    }
    const product = await getProductById(id);
    if (!product) return res.status(404).json({ error: "Product not found" });
    res.json(product);
}

export async function listProducts(req: Request, res: Response) {
    const result = listProductsQuerySchema.safeParse(req.query);
    if (!result.success) {
        return res.status(400).json(result.error.issues)
    }
    const { page, pageSize, search, categoryId } = result.data;
    const { items, total } = await getProducts(page, pageSize, search, categoryId);

    res.json({ items, total, page, pageSize })

}

