import { prisma } from "../lib/prisma.js"
type CategoryNode = { id: number, parentId: number | null }

async function getCategoryIds(categoryId: number): Promise<number[]> {

    const all = await prisma.category.findMany({
        select: { id: true, parentId: true },
    });

    return categoryFilter(all, categoryId);

}

function categoryFilter(all: CategoryNode[], categoryId: number) {
    const result = [categoryId];
    const directRep = all.filter(i => i.parentId === categoryId);
    for (const c of directRep) {
        result.push(...categoryFilter(all, c.id))
    }
    return result
}

async function getProducts(
    page: number,
    pageSize: number,
    search: string | undefined,
    categoryId: number | undefined
) {
    let ids: number[] | undefined
    if (categoryId !== undefined) {
        ids = await getCategoryIds(categoryId);

    }
    const where = {
        ...(search ? { name: { contains: search } } : {}),
        ...(ids ? { categoryId: { in: ids } } : {}),

    }


    const skip = (page - 1) * pageSize
    const total = await prisma.product.count({ where });
    const items = await prisma.product.findMany({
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