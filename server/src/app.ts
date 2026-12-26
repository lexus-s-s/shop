import express from "express";
import type { ErrorRequestHandler } from "express";
import cors from "cors";
import { shopOrigin } from "./config.js";
import productsRouter from './routes/products.routes.js'
import categoriesRouter from "./routes/categories.routes.js";
import customerRouter from "./routes/customer.routes.js";
import { paymentNotifications } from "./modules/orders/index.js";

const app = express();

app.disable("x-powered-by");
app.use("/api", (_req, res, next) => {
    res.set({
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    });
    next();
});
app.use("/api/payments/liqpay/webhook", paymentNotifications);
app.use(cors({ origin: [shopOrigin], methods: ["GET", "HEAD", "POST"], allowedHeaders: ["Content-Type"] }));
app.use("/api/customer", customerRouter);
app.use("/api/products", productsRouter)
app.use("/api/categories", categoriesRouter);

app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
});

const handleError: ErrorRequestHandler = (error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error?.status;
    if (Number.isInteger(status) && status >= 400 && status < 500) {
        res.status(status).json({ error: "Invalid request" });
        return;
    }
    console.error(req.method, req.path, error instanceof Error ? error.name : "Unexpected error");
    res.status(status === 503 || status === 502 ? status : 500).json({ error: "Service unavailable" });
};
app.use(handleError);

export default app;
