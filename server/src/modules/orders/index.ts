import { Router, urlencoded } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { requireCustomer, type CustomerResponse } from "../auth/index.js";
import { acceptPaymentNotification, orderHistory, placeOrder, processPayment } from "./service.js";

export const paymentNotifications = Router();
paymentNotifications.post("/", urlencoded({ extended: false, limit: "32kb", parameterLimit: 2, inflate: false }), async (req, res) => {
    if (!req.is("application/x-www-form-urlencoded")) return res.sendStatus(415);
    if (!await acceptPaymentNotification(req.body)) return res.sendStatus(400);
    res.status(200).send("ok");
});

export const ordersRouter = Router();
ordersRouter.use(requireCustomer);
ordersRouter.use(rateLimit({
    windowMs: 60_000,
    limit: 30,
    keyGenerator: (_req, res) => String(res.locals.customerId),
    legacyHeaders: false,
    standardHeaders: "draft-7",
    message: { error: "Too many requests" },
}));

const line = z.object({ productId: z.int().positive().max(2_147_483_647), quantity: z.int().min(1).max(10000) });
const newOrder = z.object({
    requestId: z.uuid(),
    items: z.array(line).min(1).max(100).refine(items =>
        new Set(items.map(item => item.productId)).size === items.length),
});

ordersRouter.post("/", async (req, res: CustomerResponse) => {
    const parsed = newOrder.safeParse(req.body);
    if (!parsed.success) return res.sendStatus(400);
    const { requestId, items } = parsed.data;
    const order = await placeOrder(res.locals.customerId, requestId, items);
    if (!order) return res.sendStatus(409);
    res.json(order);
});

ordersRouter.get("/", async (_req, res: CustomerResponse) => {
    res.json(await orderHistory(res.locals.customerId));
});

ordersRouter.post("/:ref/:operation", async (req, res: CustomerResponse) => {
    const { ref, operation } = req.params;
    if (operation !== "checkout" && operation !== "status" && operation !== "sandbox-pay") {
        return res.sendStatus(404);
    }
    const result = await processPayment(res.locals.customerId, ref, operation);
    if ("error" in result) return res.sendStatus(result.error === "NOT_FOUND" ? 404 : 409);
    res.json(result);
});
