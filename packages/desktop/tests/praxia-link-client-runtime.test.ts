import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { connectAsClient, generateHostInvite } from "../electron/praxia-link/config.js";
import {
  isClientMode,
  isHostMode,
  linkHostStatePath,
  resolveClientHostUrl,
  resolveLinkConnectOrigins,
  detectLanBindAddress,
  startClientSession,
  syncHostStateFile,
  LinkHostUnreachableError,
} from "../electron/praxia-link/runtime.js";

describe("praxia-link client runtime", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pl-runtime-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("isClientMode / isHostMode", () => {
    expect(isClientMode({ version: 1, role: "standalone" })).toBe(false);
    expect(isHostMode({ version: 1, role: "standalone" })).toBe(false);

    const client = connectAsClient(dir, {
      hostName: "Host",
      hostUrls: { tailscale: "https://host.tail.ts.net" },
      deviceToken: "a".repeat(43),
      certPin: "pin",
    });
    expect(isClientMode(client)).toBe(true);
    expect(isHostMode(client)).toBe(false);

    const { config: host } = generateHostInvite(dir, {
      deviceName: "Studio",
      channels: { tailscale: true, lan: false },
    });
    expect(isClientMode(host)).toBe(false);
    expect(isHostMode(host)).toBe(true);
  });

  it("resolveClientHostUrl prefers tailscale in auto mode", () => {
    const config = connectAsClient(dir, {
      hostName: "Host",
      hostUrls: {
        tailscale: "https://host.tail.ts.net/",
        lan: "https://192.168.1.50:8443",
      },
      deviceToken: "a".repeat(43),
      certPin: "pin",
      preferredChannel: "auto",
    });
    expect(resolveClientHostUrl(config)).toBe("https://host.tail.ts.net");
  });

  it("resolveClientHostUrl honors preferredChannel lan", () => {
    const config = connectAsClient(dir, {
      hostName: "Host",
      hostUrls: {
        tailscale: "https://host.tail.ts.net",
        lan: "https://192.168.1.50:8443/",
      },
      deviceToken: "a".repeat(43),
      certPin: "pin",
      preferredChannel: "lan",
    });
    expect(resolveClientHostUrl(config)).toBe("https://192.168.1.50:8443");
  });

  it("resolveLinkConnectOrigins includes LAN origin for client config", () => {
    const config = connectAsClient(dir, {
      hostName: "Host",
      hostUrls: { lan: "https://192.168.1.50:8443" },
      deviceToken: "a".repeat(43),
      certPin: "pin",
      preferredChannel: "lan",
    });
    expect(resolveLinkConnectOrigins(config)).toEqual(["https://192.168.1.50:8443"]);
  });

  it("detectLanBindAddress prefers en0 non-internal IPv4", () => {
    const ip = detectLanBindAddress({
      networkInterfaces: () => ({
        lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true, netmask: "", mac: "", cidr: null }],
        en0: [{ address: "192.168.1.42", family: "IPv4", internal: false, netmask: "", mac: "", cidr: null }],
        en1: [{ address: "10.0.0.5", family: "IPv4", internal: false, netmask: "", mac: "", cidr: null }],
      }),
    });
    expect(ip).toBe("192.168.1.42");
  });

  it("detectLanBindAddress returns null when only internal addresses", () => {
    const ip = detectLanBindAddress({
      networkInterfaces: () => ({
        lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true, netmask: "", mac: "", cidr: null }],
      }),
    });
    expect(ip).toBeNull();
  });

  it("startClientSession succeeds on ping ok", async () => {
    const config = connectAsClient(dir, {
      hostName: "Host",
      hostUrls: { tailscale: "https://host.tail.ts.net" },
      deviceToken: "device-token-secret-123456789012345678901",
      certPin: "pin",
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, version: "0.1.0" }),
    });
    const touchId = vi.fn().mockResolvedValue(undefined);

    const result = await startClientSession({
      config,
      fetch: fetchMock,
      requireTouchId: touchId,
    });

    expect(result).toEqual({ ready: true });
    expect(touchId).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://host.tail.ts.net/v1/link/ping",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: `Bearer ${config.deviceToken}`,
        }),
      }),
    );
  });

  it("startClientSession fails when ping returns 401", async () => {
    const config = connectAsClient(dir, {
      hostName: "Host",
      hostUrls: { lan: "https://192.168.1.50:8443" },
      deviceToken: "device-token-secret-123456789012345678901",
      certPin: "pin",
      preferredChannel: "lan",
    });
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });

    await expect(
      startClientSession({ config, fetch: fetchMock }),
    ).rejects.toBeInstanceOf(LinkHostUnreachableError);
  });

  it("syncHostStateFile writes lanUrl when LAN channel configured", () => {
    const { config } = generateHostInvite(dir, {
      deviceName: "Mac Studio",
      channels: { tailscale: false, lan: true },
      strictApproval: false,
    });
    const withLan = {
      ...config,
      lan: { bindAddress: "192.168.1.42", port: 8443 },
    };

    syncHostStateFile(dir, withLan);

    const written = JSON.parse(readFileSync(linkHostStatePath(dir), "utf8")) as {
      lanUrl?: string;
    };
    expect(written.lanUrl).toBe("https://192.168.1.42:8443");
  });

  it("syncHostStateFile writes expected JSON for host", () => {
    const { config } = generateHostInvite(dir, {
      deviceName: "Mac Studio",
      channels: { tailscale: true, lan: true },
      strictApproval: true,
    });

    syncHostStateFile(dir, config);

    const written = JSON.parse(readFileSync(linkHostStatePath(dir), "utf8")) as {
      enabled: boolean;
      deviceName: string;
      channels: { tailscale: boolean; lan: boolean };
      strictApproval: boolean;
      invite: { code: string; tokenHash: string; expiresAt: string };
    };

    expect(written.enabled).toBe(true);
    expect(written.deviceName).toBe("Mac Studio");
    expect(written.channels).toEqual({ tailscale: true, lan: true });
    expect(written.strictApproval).toBe(true);
    expect(written.invite.code).toBe(config.inviteCode);
    expect(written.invite.tokenHash).toBe(config.inviteTokenHash);
    expect(written.invite.expiresAt).toBe(config.inviteExpiresAt);
  });
});
