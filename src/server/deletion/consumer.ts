import { createDeletionConsumer } from "@chauffagistes/cmn/deletion";
import { logger } from "@/lib/logger";
import { prisma } from "@/server/Prisma";
import { deleteAccountData } from "./deleteAccountData";

// Singleton sur globalThis : le module peut être chargé plusieurs fois (bundles, rechargement à chaud).
const g = globalThis as typeof globalThis & { __heatboardDeletions?: true };

/** Démarre le suivi des suppressions de compte, si AUTH_SERVICE_URL et DELETION_TOKEN sont fournis. */
export function startDeletionConsumer(): void {
    if (g.__heatboardDeletions) return;

    const authUrl = process.env.AUTH_SERVICE_URL;
    const token = process.env.DELETION_TOKEN;
    if (!authUrl || !token) {
        logger.info("Suivi des suppressions de compte désactivé (AUTH_SERVICE_URL ou token absent)");
        return;
    }

    g.__heatboardDeletions = true;
    createDeletionConsumer({ authUrl, token, handler: (userId) => deleteAccountData(prisma, userId) }).start();
    logger.info("Suivi des suppressions de compte démarré");
}
