import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { safeStorage, systemPreferences } = vi.hoisted(() => ({
  safeStorage: {
    isEncryptionAvailable: vi.fn<() => boolean>(),
    encryptString: vi.fn<(plain: string) => Buffer>(),
    decryptString: vi.fn<(blob: Buffer) => string>(),
  },
  systemPreferences: {
    canPromptTouchID: vi.fn<() => boolean>(),
    promptTouchID: vi.fn<(reason: string) => Promise<void>>(),
  },
}));

vi.mock("electron", () => ({ safeStorage, systemPreferences }));

import {
  ElectronAuthOsProvider,
  TouchIdNotConfirmedError,
  requireTouchId,
  unlessTouchIdCanceled,
} from "../../electron/auth/os-auth-electron";

const realPlatform = process.platform;

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value: platform, configurable: true });
}

beforeEach(() => {
  vi.clearAllMocks();
  // safeStorage emulates a reversible OS-bound cipher over the base64 string.
  safeStorage.encryptString.mockImplementation((plain) => Buffer.from(`enc:${plain}`, "utf8"));
  safeStorage.decryptString.mockImplementation((blob) => blob.toString("utf8").slice("enc:".length));
});

afterEach(() => {
  setPlatform(realPlatform);
});

describe("ElectronAuthOsProvider", () => {
  it("reports availability from safeStorage", async () => {
    const provider = new ElectronAuthOsProvider();
    safeStorage.isEncryptionAvailable.mockReturnValue(true);
    await expect(provider.isAvailable()).resolves.toBe(true);
    safeStorage.isEncryptionAvailable.mockReturnValue(false);
    await expect(provider.isAvailable()).resolves.toBe(false);
  });

  it("round-trips a binary buffer through encrypt/decrypt", async () => {
    const provider = new ElectronAuthOsProvider();
    const secret = Buffer.from([0x00, 0x01, 0xfe, 0xff, 0x42]);

    const blob = await provider.encrypt(secret);
    expect(safeStorage.encryptString).toHaveBeenCalledWith(secret.toString("base64"));

    const restored = await provider.decrypt(blob);
    expect(restored).toEqual(secret);
  });
});

describe("requireTouchId", () => {
  it("prompts Touch ID on macOS when available", async () => {
    setPlatform("darwin");
    systemPreferences.canPromptTouchID.mockReturnValue(true);
    systemPreferences.promptTouchID.mockResolvedValue();

    await expect(requireTouchId("Déverrouiller Praxia")).resolves.toBeUndefined();
    expect(systemPreferences.promptTouchID).toHaveBeenCalledWith("Déverrouiller Praxia");
  });

  it("rejects when the user cancels Touch ID", async () => {
    setPlatform("darwin");
    systemPreferences.canPromptTouchID.mockReturnValue(true);
    systemPreferences.promptTouchID.mockRejectedValue(new Error("canceled"));

    const err = await requireTouchId("x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TouchIdNotConfirmedError);
    expect((err as TouchIdNotConfirmedError).code).toBe("touch_id_canceled");
    expect((err as Error).cause).toEqual(new Error("canceled"));
  });

  it("is a no-op when Touch ID is unavailable", async () => {
    setPlatform("darwin");
    systemPreferences.canPromptTouchID.mockReturnValue(false);

    await expect(requireTouchId("x")).resolves.toBeUndefined();
    expect(systemPreferences.promptTouchID).not.toHaveBeenCalled();
  });

  it("is a no-op off macOS", async () => {
    setPlatform("linux");

    await expect(requireTouchId("x")).resolves.toBeUndefined();
    expect(systemPreferences.canPromptTouchID).not.toHaveBeenCalled();
  });
});

describe("unlessTouchIdCanceled", () => {
  it("rend le résultat quand le déverrouillage aboutit", async () => {
    await expect(unlessTouchIdCanceled(() => Promise.resolve({ ready: true as const }))).resolves.toEqual({ ready: true });
  });

  it("Touch ID refermé : un code d'annulation, pas une erreur", async () => {
    await expect(
      unlessTouchIdCanceled(() => Promise.reject(new TouchIdNotConfirmedError(new Error("Canceled by user.")))),
    ).resolves.toEqual({ ready: false, canceled: true });
  });

  it("toute autre erreur remonte telle quelle", async () => {
    const boom = new Error("keychain item not found");
    await expect(unlessTouchIdCanceled(() => Promise.reject(boom))).rejects.toBe(boom);
  });
});
