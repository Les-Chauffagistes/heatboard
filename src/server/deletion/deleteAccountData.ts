import type { PrismaClient } from "@/app/../../generated/prisma/client";
import type { DeletionResult } from "@chauffagistes/cmn/deletion";
import { lockPayments } from "@/server/payout/lock";

/** Remplace l'identifiant du compte dans l'audit log. */
export const DELETED_ACTOR = "user:deleted";
export const DELETION_NOTE = "Compte supprimé : paiement abandonné";

/** En dessous, ce n'est pas une adresse BTC : la chercher dans les workernames toucherait n'importe quoi. */
const MIN_ADDRESS_LENGTH = 26;

const anonymousWorkername = (paymentId: string) => `compte-supprime-${paymentId}`;

/**
 * Supprime les données d'un compte (« abandonner et anonymiser ») : le membre et ses workernames
 * sont supprimés, ses paiements non versés sont annulés, et les lignes de paiement ne gardent
 * que ce qui relève de la comptabilité des blocks (montants, part, statut, txid).
 *
 * Idempotent, atomique. Refuse (`blocked`) sans rien modifier si un envoi est en cours.
 */
export async function deleteAccountData(db: PrismaClient, userId: string): Promise<DeletionResult> {
    // Prisma ignore un filtre `undefined` : sans ce garde-fou, on effacerait tous les comptes.
    if (typeof userId !== "string" || !userId) throw new Error("userId manquant");

    return db.$transaction(async (tx) => {
        await lockPayments(tx);

        const payments = await tx.payment.findMany({ where: { user: userId } });

        // Un txid sur un paiement ni envoyé ni annulé : la transaction est peut-être partie.
        const inFlight = payments.filter((p) => p.txid && (p.status === "waiting" || p.status === "pending"));
        if (inFlight.length > 0) {
            return {
                blocked: "Envoi en cours, à passer en sent ou cancelled : "
                    + inFlight.map((p) => `paiement ${p.id}`).join(", "),
            };
        }

        const user = await tx.user.findUnique({ where: { id: userId } });
        const addresses = new Set(
            [user?.address, ...payments.map((p) => p.btc_address)]
                .filter((a): a is string => !!a && a.length >= MIN_ADDRESS_LENGTH),
        );

        for (const payment of payments) {
            const unpaid = payment.status === "waiting" || payment.status === "pending";
            await tx.payment.update({
                where: { id: payment.id },
                data: {
                    user: null,
                    btc_address: null,
                    addressFrozenAt: null,
                    workername: anonymousWorkername(payment.id),
                    ...(unpaid ? { status: "cancelled" } : {}),
                },
            });
            // Exception assumée à l'audit log « append-only » : les notes sont du texte libre.
            await tx.paymentUpdate.updateMany({ where: { payment_id: payment.id }, data: { note: null } });
            if (unpaid) {
                await tx.paymentUpdate.create({
                    data: {
                        payment_id: payment.id,
                        fromStatus: payment.status,
                        toStatus: "cancelled",
                        actor: "system",
                        note: DELETION_NOTE,
                    },
                });
            }
        }
        await tx.paymentUpdate.updateMany({ where: { actor: `user:${userId}` }, data: { actor: DELETED_ACTOR } });

        // Lignes non attribuées dont le workername contient une adresse du membre.
        for (const address of addresses) {
            const rows = await tx.payment.findMany({
                where: { user: null, workername: { contains: address, mode: "insensitive" } },
                select: { id: true },
            });
            for (const { id } of rows) {
                await tx.payment.update({ where: { id }, data: { workername: anonymousWorkername(id) } });
            }
        }

        await tx.workernames.deleteMany({ where: { user: userId } });
        await tx.user.deleteMany({ where: { id: userId } });
    }, { maxWait: 10_000, timeout: 30_000 });
}
