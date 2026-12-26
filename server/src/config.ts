import "dotenv/config";

const vercel = process.env.VERCEL === "1";
const production = vercel || process.env.RENDER === "true" || process.env.NODE_ENV === "production";
const domain = process.env.VERCEL_ENV === "production"
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
    : process.env.VERCEL_URL;
const deployment = vercel && domain ? "https://" + domain : undefined;
const shop = new URL(process.env.SHOP_ORIGIN || deployment || "http://localhost:5173");
if (shop.href !== shop.origin + "/" || !["https:", "http:"].includes(shop.protocol)) {
    throw new Error("SHOP_ORIGIN must be an HTTP(S) origin without a path or credentials");
}
if (production && shop.protocol !== "https:") {
    throw new Error("Set SHOP_ORIGIN to the HTTPS address of the deployed storefront");
}
export const shopOrigin = shop.origin;
export const demoEnabled = process.env.DEMO_ENABLED === "true";
