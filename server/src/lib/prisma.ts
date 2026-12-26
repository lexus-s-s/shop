import "dotenv/config";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaLibSql } from "@prisma/adapter-libsql/web";
import { PrismaClient } from "../../generated/prisma/client.js";

function databaseAdapter() {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is required");
    if (url.startsWith("libsql://")) {
        const authToken = process.env.TURSO_AUTH_TOKEN;
        if (!authToken) throw new Error("TURSO_AUTH_TOKEN is required for Turso");
        return new PrismaLibSql({ url, authToken });
    }
    if (process.env.VERCEL === "1" || process.env.RENDER === "true") {
        throw new Error("Vercel and Render require a libsql:// DATABASE_URL");
    }
    return new PrismaBetterSqlite3({ url });
}

const adapter = databaseAdapter();
export const prisma = new PrismaClient({ adapter });
