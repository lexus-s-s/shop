import { z } from "zod";

const catalogId = z.coerce.number().int().min(1).max(2_147_483_647);
const searchTerm = z.string().trim().min(1).max(100);

export const catalogViewQuerySchema = z.object({
    page: z.coerce.number().int().min(1).max(626).optional(), // 16 items per page, maximum offset 10000
    categoryId: catalogId.optional(),
    search: searchTerm.optional(),
    suggest: searchTerm.optional(),
    detail: catalogId.optional(),
});

export const listProductsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    search: searchTerm.optional(),
    categoryId: catalogId.optional()
}).refine(({ page, pageSize }) => (page - 1) * pageSize <= 10_000, {
    path: ["page"],
    message: "Pagination offset exceeds 10000",
});
