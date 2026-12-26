import { json, Router } from "express";
import { shopOrigin } from "../config.js";
import { authRouter, googleRedirect } from "../modules/auth/index.js";
import { ordersRouter } from "../modules/orders/index.js";

const router = Router();

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.use("/google/redirect", googleRedirect);
router.use((req, res, next) => {
    if (req.method === "POST" && (req.headers.origin !== shopOrigin || !req.is("application/json"))) {
        return res.sendStatus(403);
    }
    next();
});

router.use(json({ limit: "16kb", inflate: false }));
router.use(authRouter);
router.use("/orders", ordersRouter);

export default router;
