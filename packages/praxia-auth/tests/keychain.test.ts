import { beforeEach, describe, expect, it, vi } from "vitest";

const keytarMock = vi.hoisted(() => ({
  deletePassword: vi.fn<() => Promise<boolean>>(),
  findCredentials: vi.fn<() => Promise<{ account: string; password: string }[]>>(),
  getPassword: vi.fn<() => Promise<string | null>>(),
  setPassword: vi.fn<() => Promise<void>>(),
}));

vi.mock("keytar", () => ({
  default: keytarMock,
}));

const {
  deleteSecret,
  getBinarySecret,
  getSecret,
  listAccounts,
  setBinarySecret,
  setSecret,
} = await import("../src/keychain.js");

describe("Keychain wrapper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("namespaces text secrets under praxia.*", async () => {
    keytarMock.setPassword.mockResolvedValue(undefined);
    keytarMock.getPassword.mockResolvedValue("secret-value");
    keytarMock.deletePassword.mockResolvedValue(true);

    await setSecret("master-key", "local", "secret-value");
    const secret = await getSecret("master-key", "local");
    const deleted = await deleteSecret("master-key", "local");

    expect(keytarMock.setPassword).toHaveBeenCalledWith(
      "praxia.master-key",
      "local",
      "secret-value",
    );
    expect(keytarMock.getPassword).toHaveBeenCalledWith("praxia.master-key", "local");
    expect(keytarMock.deletePassword).toHaveBeenCalledWith("praxia.master-key", "local");
    expect(secret).toBe("secret-value");
    expect(deleted).toBe(true);
  });

  it("lists account names without exposing stored passwords", async () => {
    keytarMock.findCredentials.mockResolvedValue([
      { account: "primary", password: "hidden-1" },
      { account: "backup", password: "hidden-2" },
    ]);

    await expect(listAccounts("recovery")).resolves.toEqual([
      { account: "primary" },
      { account: "backup" },
    ]);
    expect(keytarMock.findCredentials).toHaveBeenCalledWith("praxia.recovery");
  });

  it("stores and retrieves binary secrets as base64", async () => {
    keytarMock.setPassword.mockResolvedValue(undefined);
    keytarMock.getPassword.mockResolvedValue(Buffer.from([1, 2, 3, 255]).toString("base64"));

    await setBinarySecret("master-key", "local", new Uint8Array([1, 2, 3, 255]));
    const data = await getBinarySecret("master-key", "local");

    expect(keytarMock.setPassword).toHaveBeenCalledWith(
      "praxia.master-key",
      "local",
      "AQID/w==",
    );
    expect(data).toEqual(Buffer.from([1, 2, 3, 255]));
  });

  it("returns null for missing binary secrets", async () => {
    keytarMock.getPassword.mockResolvedValue(null);

    await expect(getBinarySecret("master-key", "missing")).resolves.toBeNull();
  });
});
