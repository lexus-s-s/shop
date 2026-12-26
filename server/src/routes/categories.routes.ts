import { Router } from "express";
import { getCategories } from "../services/categories.service.js";

const router = Router();

router.get("/", async (_req, res) => {
    res.json(await getCategories());
});

export default router;
