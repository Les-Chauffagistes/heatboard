/** Appelé par Next.js une fois au démarrage de chaque processus serveur. */
export async function register() {
    if (process.env.NEXT_RUNTIME === "nodejs") {
        const { startDeletionConsumer } = await import("@/server/deletion/consumer");
        startDeletionConsumer();
    }
}
