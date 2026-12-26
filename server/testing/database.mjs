import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export async function temporaryDatabase(t) {
    const dir = await mkdtemp(join(tmpdir(), "shop-test-"));
    const file = join(dir, "shop.db");
    const previousUrl = process.env.DATABASE_URL;
    let prisma;
    t.after(async () => {
        await prisma?.$disconnect();
        if (previousUrl === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = previousUrl;
        await rm(dir, { recursive: true, force: true });
    });
    const database = new DatabaseSync(file);
    try {
        const migrations = join(import.meta.dirname, "../prisma/migrations");
        const entries = await readdir(migrations, { withFileTypes: true });
        const names = entries.filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
        for (const name of names) {
            database.exec(await readFile(join(migrations, name, "migration.sql"), "utf8"));
        }
    } finally {
        database.close();
    }
    process.env.DATABASE_URL = "file:" + file;
    ({ prisma } = await import("../src/lib/prisma.ts"));
    return prisma;
}
