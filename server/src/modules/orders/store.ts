import type { Prisma } from "../../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";

export type Line = { productId: number; quantity: number };
type ReservedLine = Line & { priceCents: number };

async function reserve(tx: Prisma.TransactionClient, line: Line, demo: boolean): Promise<ReservedLine> {
    const { productId, quantity } = line;
    const where = { id: productId, stock: { gte: quantity }, priceCents: { gt: 0 } };
    // Demo orders check the same price and availability without consuming shared stock.
    const product = await tx.product.findUnique({
        where,
        select: { priceCents: true },
    });
    if (!product) throw Object.assign(new Error("Unavailable product"), { status: 409 });
    if (!demo) {
        const reserved = await tx.product.updateMany({ where, data: { stock: { decrement: quantity } } });
        if (!reserved.count) throw Object.assign(new Error("Unavailable product"), { status: 409 });
    }
    return { ...line, priceCents: product.priceCents };
}

export function reserveOrder(userId: number, paymentRef: string, items: Line[]) {
    return prisma.$transaction(async tx => {
        const existing = await tx.order.findUnique({ where: { paymentRef }, include: { items: true } });
        if (existing) {
            const quantities = new Map(existing.items.map(item => [item.productId, item.quantity]));
            if (existing.userId !== userId || items.length !== quantities.size ||
                items.some(item => quantities.get(item.productId) !== item.quantity)) {
                throw Object.assign(new Error("Order request conflict"), { status: 409 });
            }
            return existing;
        }
        const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true } });
        const reserved: ReservedLine[] = [];
        for (const item of items) reserved.push(await reserve(tx, item, user.role === "DEMO"));
        return tx.order.create({
            data: { userId, paymentRef, items: { create: reserved } },
            include: { items: true },
        });
    });
}

export function findCustomerOrder(userId: number, paymentRef: string) {
    return prisma.order.findFirst({ where: { userId, paymentRef }, include: { items: true } });
}

export function findOrderByPaymentRef(paymentRef: string) {
    return prisma.order.findUnique({ where: { paymentRef }, include: { items: true } });
}

export function listCustomerOrders(userId: number) {
    return prisma.order.findMany({
        where: { userId, paymentRef: { not: null } },
        orderBy: { id: "desc" },
        include: { items: true },
    });
}

export function finishOrder(id: number, items: Line[], status: "PAID" | "FAILED") {
    return prisma.$transaction(async tx => {
        const updated = await tx.order.updateMany({ where: { id, status: "PENDING" }, data: { status } });
        // Only the request that changed the status can release the reservation.
        if (!updated.count || status !== "FAILED") return;
        const order = await tx.order.findUniqueOrThrow({ where: { id }, select: { user: { select: { role: true } } } });
        if (order.user.role === "DEMO") return;
        for (const { productId, quantity } of items) {
            await tx.product.update({
                where: { id: productId },
                data: { stock: { increment: quantity } },
            });
        }
    });
}

export function orderStatus(id: number) {
    return prisma.order.findUniqueOrThrow({ where: { id }, select: { status: true } });
}
