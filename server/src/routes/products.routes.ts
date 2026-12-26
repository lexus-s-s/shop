import { Router } from "express";
import { getCatalogView, getProduct, listFeaturedProducts, listProducts } from "../controllers/products.controller.js";

const router = Router()
router.get('/', listProducts)
router.get('/featured', listFeaturedProducts)
router.get('/view', getCatalogView)
router.get('/:id', getProduct)

export default router
