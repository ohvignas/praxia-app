import { randomBytes } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import {
  backupToCloud,
  decodeBlobFromCloud,
  encodeBlobForCloud,
  restoreFromCloud,
  validateOptIn,
  type RecoveryBlobClient,
} from "../src/recovery-sync.js";
import { backupMasterKey } from "../src/recovery.js";

function makeClient(): RecoveryBlobClient & {
  storeRecoveryBlob: ReturnType<typeof vi.fn>;
  getRecoveryBlob: ReturnType<typeof vi.fn>;
  _stored?: { blob_b64: string; format_version: 1 };
} {
  const state: { stored?: { blob_b64: string; format_version: 1 } } = {};
  const storeRecoveryBlob = vi.fn(async (input: { blob_b64: string; format_version: 1 }) => {
    state.stored = input;
    return Promise.resolve({ stored_at: "2026-05-19T10:00:00.000Z" });
  });
  const getRecoveryBlob = vi.fn(async () => {
    if (!state.stored) throw new Error("no blob stored");
    return Promise.resolve({
      blob_b64: state.stored.blob_b64,
      format_version: state.stored.format_version,
      stored_at: "2026-05-19T10:00:00.000Z",
    });
  });
  return { storeRecoveryBlob, getRecoveryBlob };
}

describe("encodeBlobForCloud / decodeBlobFromCloud", () => {
  it("round-trip un RecoveryBlob inchangé", () => {
    const masterKey = randomBytes(32);
    const blob = backupMasterKey(masterKey, "ma passphrase BIP39 24 mots");
    const b64 = encodeBlobForCloud(blob);
    const back = decodeBlobFromCloud(b64);
    expect(back).toEqual(blob);
  });

  it("rejette une version de format inconnue", () => {
    const b64 = Buffer.from(JSON.stringify({ version: 99 }), "utf-8").toString("base64");
    expect(() => decodeBlobFromCloud(b64)).toThrow(/unsupported cloud blob version/);
  });
});

describe("backupToCloud / restoreFromCloud — round-trip", () => {
  it("upload puis restore reconstitue la même master-key", async () => {
    const masterKey = randomBytes(32);
    const passphrase = "exemple passphrase 24 mots stable";
    const client = makeClient();

    const stored = await backupToCloud(masterKey, passphrase, client);
    expect(stored.stored_at).toBe("2026-05-19T10:00:00.000Z");
    expect(client.storeRecoveryBlob).toHaveBeenCalledOnce();

    const restored = await restoreFromCloud(passphrase, client);
    expect(Buffer.compare(restored.masterKey, masterKey)).toBe(0);
  });

  it("restore échoue avec une mauvaise passphrase", async () => {
    const masterKey = randomBytes(32);
    const client = makeClient();
    await backupToCloud(masterKey, "bonne passphrase", client);

    await expect(restoreFromCloud("mauvaise passphrase", client)).rejects.toThrow(
      /wrong passphrase or corrupted blob/,
    );
  });

  it("upload envoie format_version: 1 et un base64 valide", async () => {
    const client = makeClient();
    await backupToCloud(randomBytes(32), "x", client);
    const arg = client.storeRecoveryBlob.mock.calls[0]?.[0] as { blob_b64: string; format_version: 1 };
    expect(arg.format_version).toBe(1);
    expect(arg.blob_b64).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(() => decodeBlobFromCloud(arg.blob_b64)).not.toThrow();
  });

  it("restore rejette un format_version cloud invalide", async () => {
    const client: RecoveryBlobClient = {
      storeRecoveryBlob: vi.fn(),
      getRecoveryBlob: vi.fn(async () =>
        Promise.resolve({
          blob_b64: "AAAA",
          format_version: 99 as unknown as 1,
          stored_at: "2026-05-19T10:00:00.000Z",
        }),
      ),
    };
    await expect(restoreFromCloud("x", client)).rejects.toThrow(/unsupported cloud format_version/);
  });
});

describe("validateOptIn — wizard décision recovery", () => {
  it("accepte: backup cloud activé", () => {
    expect(
      validateOptIn({ enableCloudBackup: true, acknowledgedPassphraseOnly: false }),
    ).toEqual({ ok: true });
  });

  it("accepte: pas de backup mais acquittement passphrase-only explicite", () => {
    expect(
      validateOptIn({ enableCloudBackup: false, acknowledgedPassphraseOnly: true }),
    ).toEqual({ ok: true });
  });

  it("rejette: pas de backup ET pas d'acquittement", () => {
    const r = validateOptIn({ enableCloudBackup: false, acknowledgedPassphraseOnly: false });
    expect(r.ok).toBe(false);
  });
});

describe("Sécurité — un attaquant qui obtient le blob seul ne peut pas décrypter", () => {
  it("blob fuité + passphrase manquante → décryption impossible", async () => {
    const masterKey = randomBytes(32);
    const client = makeClient();
    await backupToCloud(masterKey, "secret bien long que personne ne devine", client);

    // L'attaquant a accès à `client._stored.blob_b64` mais pas à la passphrase.
    const arg = client.storeRecoveryBlob.mock.calls[0]?.[0] as { blob_b64: string };
    const blob = decodeBlobFromCloud(arg.blob_b64);

    // Aucune des passphrases plausibles ne marche.
    for (const guess of ["password", "123456", "praxia", "azerty"]) {
      const fakeClient: RecoveryBlobClient = {
        storeRecoveryBlob: vi.fn(),
        getRecoveryBlob: vi.fn(async () =>
          Promise.resolve({ blob_b64: arg.blob_b64, format_version: 1 as const, stored_at: "x" }),
        ),
      };
      await expect(restoreFromCloud(guess, fakeClient)).rejects.toThrow();
    }
    // sanity : le blob est bien chiffré (cipher non vide)
    expect(blob.cipherB64.length).toBeGreaterThan(20);
  });
});
