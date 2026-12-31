import type { Prisma } from "@/app/../../generated/prisma/client";

/**
 * Sérialise, jusqu'à la fin de la transaction, les écritures qui ne doivent pas se croiser :
 * enregistrement d'un block, changement de statut et suppression d'un compte.
 */
export async function lockPayments(tx: Prisma.TransactionClient): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('heatboard:payments'))`;
}
