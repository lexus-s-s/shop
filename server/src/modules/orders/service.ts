import { shopOrigin } from "../../config.js";
import { matchesPayment, paymentStatus, sandboxPayments, type Payment } from "../payments/index.js";
import { findCustomerOrder, findOrderByPaymentRef, finishOrder, listCustomerOrders, orderStatus, reserveOrder, type Line } from "./store.js";

function total(items: { quantity: number; priceCents: number }[]) {
    return items.reduce((sum, item) => sum + item.quantity * item.priceCents, 0);
}

function paymentFor(ref: string, cents: number): Payment {
    return {
        ref, cents, currency: "USD",
        description: "Catix sandbox order",
        resultUrl: shopOrigin + "/?payment=" + ref,
    };
}

export async function placeOrder(userId: number, requestId: string, items: Line[]) {
    // Check provider configuration before reserving stock.
    const payments = sandboxPayments();
    const ref = "volt-" + userId + "-" + requestId;
    const order = await reserveOrder(userId, ref, items);
    if (order.status !== "PENDING") return null;
    const cents = total(order.items);
    const form = payments.checkout(paymentFor(ref, cents));
    return { ...form, ref, cents, id: order.id, status: order.status };
}

export async function orderHistory(userId: number) {
    const orders = await listCustomerOrders(userId);
    return orders.map(order => ({
        id: order.id,
        ref: order.paymentRef,
        status: order.status,
        cents: total(order.items),
    }));
}

export async function acceptPaymentNotification(body: unknown) {
    const event = sandboxPayments().verifyNotification(body);
    if (!event) return false;
    const order = await findOrderByPaymentRef(event.order_id);
    if (!order?.paymentRef || !matchesPayment(paymentFor(order.paymentRef, total(order.items)), event)) return false;
    const status = paymentStatus(event.status);
    if (order.status === "PENDING" && status !== "PENDING") {
        await finishOrder(order.id, order.items, status);
    }
    return true;
}

export async function processPayment(userId: number, ref: string, operation: "checkout" | "status") {
    const order = await findCustomerOrder(userId, ref);
    if (!order) return { error: "NOT_FOUND" } as const;
    const payment = paymentFor(ref, total(order.items));
    if (operation === "checkout") {
        if (order.status !== "PENDING") return { error: "FINALIZED" } as const;
        return sandboxPayments().checkout(payment);
    }
    if (order.status === "PENDING") {
        const status = await sandboxPayments().status(payment);
        if (status !== "PENDING") await finishOrder(order.id, order.items, status);
    }
    return orderStatus(order.id);
}
