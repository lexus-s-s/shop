import express from "express";
import type { ErrorRequestHandler } from "express";
import cors from "cors";
import productsRouter from './routes/products.routes.js'
import categoriesRouter from "./routes/categories.routes.js";
import customerRouter from "./routes/customer.routes.js";

const app = express();

app.use(cors());
app.use(express.json());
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
