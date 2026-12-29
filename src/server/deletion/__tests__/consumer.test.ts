import { beforeEach, describe, expect, it, vi } from "vitest";

const start = vi.fn();
const createDeletionConsumer = vi.fn(() => ({ start }));
vi.mock("@chauffagistes/cmn/deletion", () => ({ createDeletionConsumer }));
vi.mock("@/server/Prisma", () => ({ prisma: {} }));

const { startDeletionConsumer } = await import("../consumer");

beforeEach(() => {
    delete (globalThis as { __heatboardDeletions?: true }).__heatboardDeletions;
    vi.unstubAllEnvs();
    vi.clearAllMocks();
});

describe("startDeletionConsumer", () => {
    it.each([
        ["", ""],
        ["http://auth:8080", ""],
        ["", "token"],
    ])("reste désactivé avec AUTH_SERVICE_URL=%j et DELETION_TOKEN=%j", (url, token) => {
        vi.stubEnv("AUTH_SERVICE_URL", url);
        vi.stubEnv("DELETION_TOKEN", token);
        startDeletionConsumer();
        expect(createDeletionConsumer).not.toHaveBeenCalled();
    });

    it("démarre une seule fois par processus", () => {
        vi.stubEnv("AUTH_SERVICE_URL", "http://auth:8080");
        vi.stubEnv("DELETION_TOKEN", "token");
        startDeletionConsumer();
        startDeletionConsumer();
        expect(createDeletionConsumer).toHaveBeenCalledTimes(1);
        expect(start).toHaveBeenCalledTimes(1);
    });
});
