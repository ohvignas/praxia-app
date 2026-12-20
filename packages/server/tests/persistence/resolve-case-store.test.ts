import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { resolveCaseStore } from "../../src/context/production-context.js";
import { SqlCipherCaseStore } from "../../src/persistence/case-store.js";

describe("resolveCaseStore", () => {
  it("uses the encrypted SqlCipher store when PRAXIA_DB_KEY is set", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "praxia-rcs-"));
    const env = { PRAXIA_DB_KEY: randomBytes(32).toString("hex") } as NodeJS.ProcessEnv;
    const store = resolveCaseStore(env, dataDir);

    expect(store).toBeInstanceOf(SqlCipherCaseStore);
    expect(existsSync(join(dataDir, "praxia.db"))).toBe(true);

    // Empty list works without seeding (no FK needed) and proves the DB is usable.
    const res = await store.list({ limit: 50, cabinet_id: "cab-x", user_id: 1, isAdmin: true });
    expect(res.data).toEqual([]);
  });
});
