import { Router } from "express";
import { prisma } from "../lib/prisma.js";

const router = Router();

router.get("/", async (_req, res) => {
    const categories = await prisma.category.findMany({
        select: { id: true, name: true, slug: true, parentId: true },
        orderBy: { id: "asc" },
    });
    res.json(categories);
});

export default router;
