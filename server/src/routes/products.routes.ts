import { Router } from "express";
import { getProduct, listFeaturedProducts, listProducts } from "../controllers/products.controller.js";

const router = Router()
router.get('/', listProducts)
router.get('/featured', listFeaturedProducts)
router.get('/:id', getProduct)

export default router
