import { once } from "node:events";
import { join } from "node:path";
import express from "express";
import vercel from "../../vercel.json" with { type: "json" };
import { temporaryDatabase } from "./database.mjs";

export async function startStorefront(after) {
    const site = express();
    const server = site.listen(0, "127.0.0.1");
    after(() => new Promise(resolve => server.close(resolve)));
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    process.env.SHOP_ORIGIN = origin;
    process.env.DEMO_ENABLED = "true";
    process.env.GOOGLE_CLIENT_ID = "";
    process.env.LIQPAY_WEBHOOK_URL = origin + "/api/payments/liqpay/webhook";
    process.env.LIQPAY_PUBLIC_KEY = "sandbox_e2e";
    process.env.LIQPAY_PRIVATE_KEY = "sandbox_e2e_private";
    const prisma = await temporaryDatabase({ after });
    const { default: app } = await import("../src/app.ts");
    site.use(app);
    const storefront = join(import.meta.dirname, "../../client/dist");
    site.use(express.static(storefront, {
        setHeaders(res) {
            for (const { key, value } of vercel.headers[0].headers) res.setHeader(key, value);
        },
    }));
    site.get(/^(?!\/api(?:\/|$))/, (req, res, next) => {
        if (!req.accepts("html")) return next();
        res.status(404).sendFile("404.html", { root: storefront });
    });
    const electronics = await prisma.category.create({ data: { name: "Electronics", slug: "electronics" } });
    const laptops = await prisma.category.create({
        data: { name: "Laptops", slug: "laptops", parentId: electronics.id },
    });
    const books = await prisma.category.create({ data: { name: "Books", slug: "books" } });
    const laptop = await prisma.product.create({
        data: { name: "Travel laptop", description: "Asus dual screens", priceCents: 12000, stock: 2, categoryId: laptops.id },
    });
    await prisma.product.createMany({ data: [
        { name: "Studio laptop", description: "Dell touchscreen", priceCents: 8999, stock: 0, categoryId: laptops.id },
        ...Array.from({ length: 15 }, (_, index) => ({
            name: "Atlas " + (index + 1), description: "World geography", priceCents: 990, stock: 20, categoryId: books.id,
        })),
    ] });
    return { origin, prisma, laptop };
}
