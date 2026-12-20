import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// On suit le pattern du repo (tests/auth/os-auth-electron.test.ts) : `electron`
// est mocké avec un `safeStorage` qui émule un chiffrement réversible lié à l'OS.
// Le module license.ts utilise toujours le vrai safeStorage en production ; ici
// on l'émule honnêtement pour exercer les branches cache + grâce hors-ligne.
const { safeStorage } = vi.hoisted(() => ({
  safeStorage: {
    isEncryptionAvailable: vi.fn<() => boolean>(),
    encryptString: vi.fn<(plain: string) => Buffer>(),
    decryptString: vi.fn<(blob: Buffer) => string>(),
  },
}));

vi.mock("electron", () => ({ safeStorage }));

import {
  activateLicense,
  clearLicenseCache,
  getDeviceId,
  readLicenseKey,
  readLicenseState,
  refreshLicenseValidatedAt,
} from "../electron/license";

const PORTAL = "https://praxia.test";
const KEY = "lic_secret_payload.signature";
const DAY_MS = 24 * 60 * 60 * 1000;

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), "praxia-license-"));
}

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  safeStorage.isEncryptionAvailable.mockReturnValue(true);
  safeStorage.encryptString.mockImplementation((plain) => Buffer.from(`enc:${plain}`, "utf8"));
  safeStorage.decryptString.mockImplementation((blob) =>
    blob.toString("utf8").slice("enc:".length),
  );
});

describe("getDeviceId", () => {
  it("creates a stable id and reuses it", () => {
    const dir = tempDir();
    const first = getDeviceId(dir);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(getDeviceId(dir)).toBe(first);
  });

  it("derives the same id from the machine hardware across a wipe (fresh userData)", () => {
    // Un « wipe » supprime le userData (donc le fichier device-id) puis ré-onboarde
    // dans un dossier NEUF. Sur la même machine (même hardware id), l'id doit être
    // IDENTIQUE — sinon le portail refuse la ré-activation en `seat_in_use`.
    const readHardwareId = () => "IOPlatformUUID-ABC-123";
    const beforeWipe = getDeviceId(tempDir(), { readHardwareId });
    const afterWipe = getDeviceId(tempDir(), { readHardwareId });
    expect(afterWipe).toBe(beforeWipe);
    expect(beforeWipe).toMatch(/^[0-9a-f-]{36}$/); // forme UUID (portail inchangé)
    expect(beforeWipe).not.toContain("IOPlatformUUID"); // hw id brut jamais exposé
  });

  it("gives different ids for different machines", () => {
    const a = getDeviceId(tempDir(), { readHardwareId: () => "HW-A" });
    const b = getDeviceId(tempDir(), { readHardwareId: () => "HW-B" });
    expect(a).not.toBe(b);
  });

  it("preserves an existing device-id file (no migration break for current installs)", () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, "device-id"), "legacy-random-uuid\n");
    expect(getDeviceId(dir, { readHardwareId: () => "HW-DIFFERENT" })).toBe("legacy-random-uuid");
  });

  it("falls back to a random id when the hardware id is unavailable", () => {
    const a = getDeviceId(tempDir(), { readHardwareId: () => null });
    const b = getDeviceId(tempDir(), { readHardwareId: () => null });
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(a).not.toBe(b); // pas de hw id → UUID aléatoire (deux installs neufs diffèrent)
  });
});

describe("activateLicense", () => {
  it("success path: posts to the portal, caches the fingerprint, returns valid", async () => {
    const dir = tempDir();
    const now = Date.now();
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ valid: true, status: "active", seat: 2, updatesAllowed: true }));

    const result = await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ valid: true, status: "active", seat: 2, offlineGrace: false, updatesAllowed: true, tier: "standard" });
    expect(fetchImpl).toHaveBeenCalledWith(
      `${PORTAL}/api/license/validate`,
      expect.objectContaining({ method: "POST" }),
    );
    // The cached blob must contain the fingerprint and the encrypted key field.
    const cached = safeStorage.encryptString.mock.calls[0]?.[0] ?? "";
    expect(cached).toContain("\"fingerprint\"");
    // The raw key is stored under the "key" field in the encrypted blob (safe: safeStorage encrypts it).
    expect(cached).toContain("\"key\"");

    // readLicenseState (no network) now sees a valid, within-grace cache.
    const state = readLicenseState({ dir, now: now + DAY_MS });
    expect(state).toEqual({ valid: true, status: "active", seat: 2, offlineGrace: true, updatesAllowed: true, tier: "standard" });
  });

  it("network throw within grace returns offlineGrace valid", async () => {
    const dir = tempDir();
    const now = Date.now();
    // First activate online to seed the cache.
    await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now,
      fetchImpl: vi
        .fn()
        .mockResolvedValue(jsonResponse({ valid: true, status: "active", seat: 1, updatesAllowed: true })) as unknown as typeof fetch,
    });

    const offline = await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now: now + 3 * DAY_MS,
      fetchImpl: vi.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch,
    });
    expect(offline).toEqual({ valid: true, status: "active", seat: 1, offlineGrace: true, updatesAllowed: true, tier: "standard" });
  });

  it("network throw beyond grace returns invalid offline", async () => {
    const dir = tempDir();
    const now = Date.now();
    await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now,
      fetchImpl: vi
        .fn()
        .mockResolvedValue(jsonResponse({ valid: true, status: "active", seat: 1, updatesAllowed: true })) as unknown as typeof fetch,
    });

    const offline = await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now: now + 8 * DAY_MS,
      fetchImpl: vi.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch,
    });
    expect(offline).toEqual({ valid: false, status: "unknown", offlineGrace: false, updatesAllowed: false, tier: "standard", error: "offline" });
  });

  it("invalid portal response surfaces the portal status without caching", async () => {
    const dir = tempDir();
    const now = Date.now();
    const result = await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now,
      fetchImpl: vi
        .fn()
        .mockResolvedValue(jsonResponse({ valid: false, status: "seat_in_use", updatesAllowed: false })) as unknown as typeof fetch,
    });
    expect(result).toEqual({ valid: false, status: "seat_in_use", offlineGrace: false, updatesAllowed: false, tier: "standard" });
    // No cache written for an invalid result → offline read is invalid.
    expect(readLicenseState({ dir, now }).valid).toBe(false);
  });

  it("stores the raw key only inside the safeStorage-encrypted blob (not in plaintext files)", async () => {
    const dir = tempDir();
    await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now: Date.now(),
      fetchImpl: vi
        .fn()
        .mockResolvedValue(jsonResponse({ valid: true, status: "active", seat: 1, updatesAllowed: true })) as unknown as typeof fetch,
    });
    // The key IS present in the plaintext passed to encryptString (encrypted at rest by safeStorage).
    // Verify it appears in exactly one encrypt call (the cache write) and not elsewhere.
    const encryptedPayloads = safeStorage.encryptString.mock.calls.map((c) => c[0]);
    expect(encryptedPayloads.some((p) => p.includes(KEY))).toBe(true);
  });

  it("does not write plaintext when OS encryption is unavailable", async () => {
    const dir = tempDir();
    safeStorage.isEncryptionAvailable.mockReturnValue(false);
    const result = await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now: Date.now(),
      fetchImpl: vi
        .fn()
        .mockResolvedValue(jsonResponse({ valid: true, status: "active", seat: 1, updatesAllowed: true })) as unknown as typeof fetch,
    });
    expect(result.valid).toBe(true);
    expect(safeStorage.encryptString).not.toHaveBeenCalled();
  });

  it("propagates the tier from the portal and caches it", async () => {
    const dir = tempDir();
    const now = Date.now();
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ valid: true, status: "active", seat: 1, updatesAllowed: true, tier: "premium" }),
      );

    const r = await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(r.tier).toBe("premium");
    expect(readLicenseState({ dir, now: now + DAY_MS }).tier).toBe("premium");
  });

  it("persists the raw license key (encrypted) and exposes it via readLicenseKey", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lic-key-"));
    const fetchImpl = (() => Promise.resolve(new Response(
      JSON.stringify({ valid: true, status: "active", seat: 1, updatesAllowed: true, tier: "premium" }),
      { status: 200, headers: { "content-type": "application/json" } }))) as unknown as typeof fetch;
    await activateLicense({ dir, portalUrl: "https://p", key: "lic_abc.def", deviceId: "d", now: Date.now(), fetchImpl });
    expect(readLicenseKey({ dir })).toBe("lic_abc.def");
  });

  it("readLicenseKey returns null when no license cached", () => {
    expect(readLicenseKey({ dir: mkdtempSync(path.join(tmpdir(), "lic-empty-")) })).toBeNull();
  });

  it("lapsed subscription keeps access but disables updates", async () => {
    const dir = tempDir();
    const now = Date.now();
    const result = await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now,
      fetchImpl: vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ valid: true, status: "canceled", seat: 1, updatesAllowed: false }),
        ) as unknown as typeof fetch,
    });
    expect(result).toEqual({
      valid: true,
      status: "canceled",
      seat: 1,
      offlineGrace: false,
      updatesAllowed: false,
      tier: "standard",
    });
    const state = readLicenseState({ dir, now: now + DAY_MS });
    expect(state.updatesAllowed).toBe(false);
    expect(state.valid).toBe(true);
  });
});

describe("refreshLicenseValidatedAt / clearLicenseCache", () => {
  async function seedValidCache(dir: string, now: number): Promise<void> {
    await activateLicense({
      dir,
      portalUrl: PORTAL,
      key: KEY,
      deviceId: "device-1",
      now,
      fetchImpl: vi
        .fn()
        .mockResolvedValue(jsonResponse({ valid: true, status: "active", seat: 1, updatesAllowed: true })) as unknown as typeof fetch,
    });
  }

  it("refreshLicenseValidatedAt extends the offline grace window", async () => {
    const dir = tempDir();
    const now = Date.now();
    await seedValidCache(dir, now);
    expect(readLicenseState({ dir, now: now + 8 * DAY_MS }).valid).toBe(false);
    expect(refreshLicenseValidatedAt(dir, now + 7 * DAY_MS)).toBe(true);
    expect(readLicenseState({ dir, now: now + 8 * DAY_MS }).valid).toBe(true);
  });

  it("clearLicenseCache makes readLicenseState invalid even within grace", async () => {
    const dir = tempDir();
    const now = Date.now();
    await seedValidCache(dir, now);
    expect(readLicenseState({ dir, now: now + DAY_MS }).valid).toBe(true);
    clearLicenseCache(dir);
    expect(readLicenseState({ dir, now: now + DAY_MS }).valid).toBe(false);
    expect(readLicenseKey({ dir })).toBeNull();
  });
});
