import { randomUUID } from "node:crypto";
import { demoEnabled } from "../../config.js";
import { prisma } from "../../lib/prisma.js";

const profile = { id: true, name: true, email: true, role: true } as const;
const account = { id: true, role: true } as const;

type NewAccount = {
    email: string;
    name: string;
    passwordHash: string;
    googleSub?: string;
};

export function findPasswordAccount(email: string) {
    return prisma.user.findUnique({
        where: { email },
        select: { ...account, passwordHash: true },
    });
}

function findGoogleAccount(googleSub: string) {
    return prisma.user.findUnique({ where: { googleSub }, select: account });
}

async function createAccount(data: NewAccount) {
    try {
        return await prisma.user.create({ data, select: account });
    } catch (error) {
        if ((error as { code?: string }).code === "P2002") return null;
        throw error;
    }
}

export function registerAccount(email: string, passwordHash: string, name?: string) {
    const displayName = name ?? email.slice(0, email.lastIndexOf("@")).slice(0, 80);
    return createAccount({ email, passwordHash, name: displayName });
}

export async function getOrCreateGoogleAccount(googleSub: string, email: string, name?: string) {
    const existing = await findGoogleAccount(googleSub);
    if (existing) return existing;
    const created = await createAccount({ googleSub, email, name: name || email, passwordHash: "" });
    // A concurrent registration may own the email. Only the same Google subject can sign in.
    return created ?? findGoogleAccount(googleSub);
}

export function findSessionCustomer(sessionHash: string) {
    return prisma.user.findFirst({
        where: { sessionHash, sessionUntil: { gt: new Date() }, role: demoEnabled ? { in: ["CUSTOMER", "DEMO"] } : "CUSTOMER" },
        select: profile,
    });
}

export async function createDemoCustomer(sessionHash: string, sessionUntil: Date) {
    // Reclaim a bounded batch of expired or signed-out demo profiles on the next visit.
    const expired = await prisma.user.findMany({
        where: { role: "DEMO", OR: [{ sessionUntil: null }, { sessionUntil: { lte: new Date() } }] },
        select: { id: true },
        take: 10,
    });
    if (expired.length) {
        const userId = { in: expired.map(user => user.id) };
        await prisma.$transaction([
            prisma.orderItem.deleteMany({ where: { order: { userId } } }),
            prisma.order.deleteMany({ where: { userId } }),
            prisma.user.deleteMany({ where: { id: userId, role: "DEMO" } }),
        ]);
    }
    return prisma.user.create({
        data: {
            role: "DEMO", name: "Demo Buyer", email: randomUUID() + "@demo.invalid",
            passwordHash: "", sessionHash, sessionUntil,
        },
        select: profile,
    });
}

export function saveSession(id: number, sessionHash: string, sessionUntil: Date) {
    return prisma.user.update({
        where: { id },
        data: { sessionHash, sessionUntil },
        select: profile,
    });
}

export function revokeSession(sessionHash: string) {
    return prisma.user.updateMany({
        where: { sessionHash, role: { in: ["CUSTOMER", "DEMO"] } },
        data: { sessionHash: null, sessionUntil: null },
    });
}
