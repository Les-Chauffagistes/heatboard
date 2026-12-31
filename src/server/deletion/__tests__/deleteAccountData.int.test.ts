import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/Prisma";
import { COMMUNITY_POOL_ADDRESS as POOL } from "@/app/constants/columns";
import { BlockPayoutService } from "@/server/payout/BlockPayoutService";
import { ValidationError } from "@/server/payout/errors";
import { lockPayments } from "@/server/payout/lock";
import { deleteAccountData, DELETED_ACTOR, DELETION_NOTE } from "../deleteAccountData";

const ADDRESS = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const TXID = "a".repeat(64);
let height = 900_000;

const service = (workernames: string[]) => new BlockPayoutService({
    db: prisma,
    history: {
        getDistribution: async () => workernames.map((workername) => ({ workername, part: 1 / workernames.length })),
    },
    reward: { getRewardSatoshi: async () => 312_500_000n },
    poolAddress: POOL,
});

async function member(id: string, ...names: string[]) {
    await prisma.user.create({ data: { id, address: ADDRESS, confirmedAt: new Date() } });
    for (const workername of names) {
        await prisma.workernames.create({ data: { workername, user: id, btc_address: POOL, status: "done", code: "x" } });
    }
}

const register = (names: string[]) =>
    service(names).registerBlock({ height: ++height, minedAt: new Date(), idempotencyKey: crypto.randomUUID() });

const paymentOf = (block: number) =>
    prisma.payment.findFirstOrThrow({ where: { block }, include: { updates: { orderBy: { created_at: "asc" } } } });

beforeEach(async () => {
    await prisma.$executeRawUnsafe(
        'TRUNCATE "paymentUpdate", "payment", "block", "workernames", "user" RESTART IDENTITY CASCADE',
    );
});

afterAll(() => prisma.$disconnect());

describe("deleteAccountData", () => {
    it("supprime le membre et ses workernames, sans toucher aux autres", async () => {
        await member("1", "rig1");
        await member("2", "rig2");

        expect(await deleteAccountData(prisma, "1")).toBeUndefined();

        expect((await prisma.user.findMany()).map((u) => u.id)).toEqual(["2"]);
        expect((await prisma.workernames.findMany()).map((w) => w.user)).toEqual(["2"]);
    });

    it("annule un paiement non versé et l'anonymise, montant conservé", async () => {
        await member("1", `${ADDRESS}.rig`);
        const { block } = await register([`${ADDRESS}.rig`]);
        const { id } = await paymentOf(block.height);
        await prisma.paymentUpdate.create({
            data: { payment_id: id, fromStatus: "waiting", toStatus: "pending", actor: "user:1", note: ADDRESS },
        });

        await deleteAccountData(prisma, "1");

        const payment = await paymentOf(block.height);
        expect(payment).toMatchObject({
            status: "cancelled",
            user: null,
            btc_address: null,
            addressFrozenAt: null,
            amountSatoshi: 312_500_000n,
        });
        expect(payment.workername).toBe(`compte-supprime-${id}`);
        expect(payment.updates.map((u) => u.actor)).toContain(DELETED_ACTOR);
        expect(payment.updates.map((u) => u.actor)).not.toContain("user:1");
        expect(payment.updates.map((u) => u.note).filter(Boolean)).toEqual([DELETION_NOTE]);
    });

    it("garde le statut et le txid d'un paiement versé", async () => {
        await member("1", "rig1");
        const { block } = await register(["rig1"]);
        const { id } = await paymentOf(block.height);
        await service([]).changeStatus(id, "sent", { actor: "admin", txid: TXID, note: "pour Jean" });

        await deleteAccountData(prisma, "1");

        const payment = await paymentOf(block.height);
        expect(payment).toMatchObject({ status: "sent", txid: TXID, user: null, btc_address: null });
        expect(payment.updates.every((u) => u.note === null)).toBe(true);
    });

    it("bloque sans rien modifier si un envoi est en cours, puis passe une fois résolu", async () => {
        await member("1", "rig1");
        const { block } = await register(["rig1"]);
        const { id } = await paymentOf(block.height);
        await prisma.payment.update({ where: { id }, data: { txid: TXID } });

        expect(await deleteAccountData(prisma, "1")).toEqual({ blocked: expect.stringContaining(id) });
        expect(await prisma.user.count()).toBe(1);
        expect(await prisma.workernames.count()).toBe(1);
        expect(await paymentOf(block.height)).toMatchObject({ user: "1", status: "pending", btc_address: ADDRESS });

        await service([]).changeStatus(id, "sent", { actor: "admin" });
        expect(await deleteAccountData(prisma, "1")).toBeUndefined();
    });

    it("rend le paiement abandonné définitivement impayable", async () => {
        await member("1", "rig1");
        const { block } = await register(["rig1"]);
        const { id } = await paymentOf(block.height);
        await deleteAccountData(prisma, "1");

        for (const status of ["pending", "sent"] as const) {
            await expect(service([]).changeStatus(id, status, { actor: "admin" })).rejects.toThrow(ValidationError);
        }
    });

    it("ne rattache plus rien au compte sur les blocks suivants", async () => {
        await member("1", "rig1");
        await deleteAccountData(prisma, "1");

        const { block } = await register(["rig1"]);

        expect(await paymentOf(block.height)).toMatchObject({ user: null, btc_address: null, status: "waiting" });
    });

    it("attend l'enregistrement d'un block en cours, puis annule aussi son paiement", async () => {
        await member("1", "rig1");
        let deletion: ReturnType<typeof deleteAccountData> | undefined;

        // Même verrou que registerBlock : la suppression démarre pendant qu'il est tenu.
        await prisma.$transaction(async (tx) => {
            await lockPayments(tx);
            deletion = deleteAccountData(prisma, "1");
            await new Promise((resolve) => setTimeout(resolve, 300));
            await tx.block.create({
                data: { height: ++height, minedAt: new Date(), rewardSatoshi: 1n, idempotencyKey: crypto.randomUUID() },
            });
            await tx.payment.create({
                data: { block: height, workername: "rig1", part: 1, amountSatoshi: 1n, user: "1", status: "pending", btc_address: ADDRESS },
            });
        });
        await deletion;

        expect(await paymentOf(height)).toMatchObject({ user: null, btc_address: null, status: "cancelled" });
    });

    it("anonymise les lignes non attribuées dont le workername contient l'adresse du membre", async () => {
        await member("1");
        const { block } = await register([`${ADDRESS}.autre`]);

        await deleteAccountData(prisma, "1");

        expect((await paymentOf(block.height)).workername).not.toContain(ADDRESS);
    });

    it("est idempotent, y compris appelé en parallèle", async () => {
        await member("1", "rig1");
        await register(["rig1"]);

        await Promise.all([deleteAccountData(prisma, "1"), deleteAccountData(prisma, "1")]);
        expect(await deleteAccountData(prisma, "1")).toBeUndefined();

        expect(await prisma.paymentUpdate.count({ where: { note: DELETION_NOTE } })).toBeLessThanOrEqual(1);
    });

    it("refuse un identifiant manquant", async () => {
        await member("1", "rig1");
        await expect(deleteAccountData(prisma, undefined as unknown as string)).rejects.toThrow();
        expect(await prisma.user.count()).toBe(1);
    });
});
