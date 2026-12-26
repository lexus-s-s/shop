import { prisma } from "../lib/prisma.js"
import { catalogUk } from "../../../shared/catalog-uk.js";
type CategoryNode = { id: number, parentId: number | null }

const publicProductFields = {
    id: true,
    name: true,
    description: true,
    priceCents: true,
    stock: true,
    imageUrl: true,
    categoryId: true,
    createdAt: true,
    updatedAt: true,
} as const;

export async function getFeaturedProducts() {
    const groups = await prisma.product.groupBy({
        by: ["categoryId"],
        _min: { id: true },
        orderBy: { categoryId: "asc" },
        take: 48,
    });
    const ids = groups.map(group => group._min.id).filter(id => id !== null);
    return prisma.product.findMany({
        where: { id: { in: ids } },
        select: publicProductFields,
        orderBy: { categoryId: "asc" },
    });
}

export function getProductById(id: number) {
    return prisma.product.findUnique({ where: { id }, select: publicProductFields });
}

async function getCategoryIds(categoryId: number): Promise<number[]> {

    const all = await prisma.category.findMany({
        select: { id: true, parentId: true },
    });

    return categoryFilter(all, categoryId);

}

export function categoryFilter(all: CategoryNode[], categoryId: number) {
    const children = new Map<number, number[]>();
    for (const { id, parentId } of all) {
        if (parentId === null) continue;
        const siblings = children.get(parentId);
        if (siblings) siblings.push(id);
        else children.set(parentId, [id]);
    }
    const visited = new Set([categoryId]);
    for (const id of visited) {
        for (const child of children.get(id) ?? []) visited.add(child);
    }
    return Array.from(visited);
}

async function getProducts(
    page: number,
    pageSize: number,
    search: string | undefined,
    categoryId: number | undefined,
    categories?: CategoryNode[]
) {
    let ids: number[] | undefined
    if (categoryId !== undefined) {
        ids = categories ? categoryFilter(categories, categoryId) : await getCategoryIds(categoryId);

    }
    const where = {
        ...(search ? { OR: [
            { name: { contains: search } },
            { name: { in: Object.keys(catalogUk).filter(name => catalogUk[name]?.[0].toLowerCase().includes(search.toLowerCase())) } },
        ] } : {}),
        ...(ids ? { categoryId: { in: ids } } : {}),

    }


    const skip = (page - 1) * pageSize
    const total = await prisma.product.count({ where });
    const items = await prisma.product.findMany({
        select: publicProductFields,
        where,
        orderBy: {
            id: 'asc',
        },
        skip,
        take: pageSize
    })
    return { items, total };
}
export default getProducts

// Leaf-category filters and sorting operate on all products in that category.
export async function getLeafProducts(categoryId: number) {
    const items = await prisma.product.findMany({
        where: { categoryId }, select: publicProductFields, orderBy: { id: "asc" },
    });
    return { items, total: items.length };
}
