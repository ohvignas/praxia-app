// Garde centrale de `safeStorage` (electron/safe-storage-guard.ts). En mode sonde, AUCUN appel ne doit atteindre le
// vrai `safeStorage` : sinon, si Chromium n'honorait pas `use-mock-keychain`, l'app signée lirait la vraie clé
// « @praxia/desktop Safe Storage » du Trousseau, et l'empreinte de la sonde (création/modification seulement) n'en
// verrait rien. Ici, le `safeStorage` simulé LÈVE une exception à chaque appel : tout appel atteint fait échouer le test.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { safeStorage } = vi.hoisted(() => {
  const boom = (name: string) => () => {
    throw new Error(`safeStorage.${name} atteint`);
  };
  return {
    safeStorage: {
      isEncryptionAvailable: vi.fn(boom("isEncryptionAvailable")),
      encryptString: vi.fn(boom("encryptString")),
      decryptString: vi.fn(boom("decryptString")),
    },
  };
});

vi.mock("electron", () => ({ safeStorage, systemPreferences: { canPromptTouchID: () => false } }));

const DAY_MS = 24 * 60 * 60 * 1000;

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), "praxia-guard-"));
}

function expectNoSafeStorageCall(): void {
  expect(safeStorage.isEncryptionAvailable).not.toHaveBeenCalled();
  expect(safeStorage.encryptString).not.toHaveBeenCalled();
  expect(safeStorage.decryptString).not.toHaveBeenCalled();
}

// Le verrou est à sens unique (aucune fonction pour le lever) : chaque test recharge les modules.
async function load() {
  vi.resetModules();
  const guard = await import("../electron/safe-storage-guard");
  const license = await import("../electron/license");
  const osAuth = await import("../electron/auth/os-auth-electron");
  return { guard, license, osAuth };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("safe-storage-guard — mode sonde", () => {
  it("verrouillé : indisponible, chiffrer et déchiffrer refusés, sans jamais appeler safeStorage", async () => {
    const { guard } = await load();
    guard.lockSafeStorageForProbe();
    expect(guard.isSafeStorageLocked()).toBe(true);
    expect(guard.guardedSafeStorage.isEncryptionAvailable()).toBe(false);
    expect(() => guard.guardedSafeStorage.encryptString("x")).toThrow(/Mode sonde/);
    expect(() => guard.guardedSafeStorage.decryptString(Buffer.from("x"))).toThrow(/Mode sonde/);
    expectNoSafeStorageCall();
  });

  it("non verrouillé : délègue au vrai safeStorage", async () => {
    const { guard } = await load();
    safeStorage.isEncryptionAvailable.mockReturnValueOnce(true);
    safeStorage.encryptString.mockReturnValueOnce(Buffer.from("enc"));
    safeStorage.decryptString.mockReturnValueOnce("plain");
    expect(guard.isSafeStorageLocked()).toBe(false);
    expect(guard.guardedSafeStorage.isEncryptionAvailable()).toBe(true);
    expect(guard.guardedSafeStorage.encryptString("plain").toString()).toBe("enc");
    expect(guard.guardedSafeStorage.decryptString(Buffer.from("enc"))).toBe("plain");
  });

  it("licence en sonde : license.bin présent, mais « aucune licence » partout et aucun appel safeStorage", async () => {
    const { guard, license } = await load();
    guard.lockSafeStorageForProbe();
    const dir = tempDir();
    writeFileSync(path.join(dir, "license.bin"), Buffer.from("blob-chiffre-du-vrai-trousseau"));
    const now = Date.now();
    // praxia:license-status → readLicenseState ; coffre → readLicenseKey ; compte → readAccountIdentity.
    expect(license.readLicenseState({ dir, now })).toMatchObject({ valid: false, offlineGrace: false });
    expect(license.readLicenseKey({ dir })).toBeNull();
    expect(license.readAccountIdentity({ dir })).toBeNull();
    expect(license.refreshLicenseValidatedAt(dir, now + DAY_MS)).toBe(false);
    expectNoSafeStorageCall();
    // Rien n'est écrit non plus.
    expect(readFileSync(path.join(dir, "license.bin"), "utf8")).toBe("blob-chiffre-du-vrai-trousseau");
  });

  it("activation hors-ligne en sonde : aucune grâce, aucun appel safeStorage, aucune écriture", async () => {
    const { guard, license } = await load();
    guard.lockSafeStorageForProbe();
    const dir = tempDir();
    const offline = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    const res = await license.activateLicense({ dir, portalUrl: "https://p.test", key: "k", deviceId: "d", now: 1, fetchImpl: offline });
    expect(res.valid).toBe(false);
    const ok = (() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ valid: true, status: "active", updatesAllowed: true }) })) as unknown as typeof fetch;
    await license.activateLicense({ dir, portalUrl: "https://p.test", key: "k", deviceId: "d", now: 1, fetchImpl: ok });
    expect(readdirSync(dir)).toEqual([]);
    expectNoSafeStorageCall();
  });

  it("clé de la base en sonde : le fournisseur OS se dit indisponible et refuse, sans appel safeStorage", async () => {
    const { guard, osAuth } = await load();
    guard.lockSafeStorageForProbe();
    const provider = new osAuth.ElectronAuthOsProvider();
    await expect(provider.isAvailable()).resolves.toBe(false);
    await expect(provider.encrypt(Buffer.from("k"))).rejects.toThrow(/Mode sonde/);
    await expect(provider.decrypt(Buffer.from("k"))).rejects.toThrow(/Mode sonde/);
    expectNoSafeStorageCall();
  });
});

describe("license.ts — fichier vérifié AVANT isEncryptionAvailable (hors sonde aussi)", () => {
  it("sans license.bin : aucun appel safeStorage", async () => {
    const { license } = await load();
    const dir = tempDir();
    expect(license.readLicenseState({ dir, now: Date.now() }).valid).toBe(false);
    expect(license.readLicenseKey({ dir })).toBeNull();
    expect(license.readAccountIdentity({ dir })).toBeNull();
    expectNoSafeStorageCall();
  });
});

describe("accès à safeStorage : un seul point d'entrée", () => {
  const electronDir = path.join(__dirname, "..", "electron");
  const files = (readdirSync(electronDir, { recursive: true }) as string[])
    .filter((f) => /\.(ts|tsx|js|mjs|cjs)$/.test(f) && !/\.test\./.test(f))
    .map((f) => path.join(electronDir, f));

  it("aucun `safeStorage.<méthode>` ni import de safeStorage hors de safe-storage-guard.ts", () => {
    expect(files.length).toBeGreaterThan(10);
    const offenders: string[] = [];
    for (const file of files) {
      if (path.basename(file) === "safe-storage-guard.ts") continue;
      const text = readFileSync(file, "utf8");
      if (/\bsafeStorage\s*\.\s*[A-Za-z_]/.test(text)) offenders.push(`${file} : appel safeStorage.`);
      if (/import\s*\{[^}]*\bsafeStorage\b[^}]*\}\s*from\s*["']electron["']/.test(text)) offenders.push(`${file} : import de safeStorage`);
      if (/\[\s*["']safeStorage["']\s*\]|require\(\s*["']electron["']\s*\)\s*\.\s*safeStorage/.test(text)) offenders.push(`${file} : accès détourné`);
    }
    expect(offenders).toEqual([]);
  });

  it("main.ts verrouille la garde en mode sonde, avant setPath et avant whenReady", () => {
    const main = readFileSync(path.join(electronDir, "main.ts"), "utf8");
    const lock = main.indexOf("lockSafeStorageForProbe()");
    expect(lock).toBeGreaterThan(main.indexOf("const probeInput = {"));
    expect(lock).toBeLessThan(main.indexOf('app.setPath("userData", probe.dir)'));
    expect(lock).toBeLessThan(main.indexOf("void app.whenReady().then("));
  });
});
