import { prisma } from "../lib/prisma.js";

export function getCategories() {
    return prisma.category.findMany({
        select: { id: true, name: true, slug: true, parentId: true },
        orderBy: { id: "asc" },
    });
}
