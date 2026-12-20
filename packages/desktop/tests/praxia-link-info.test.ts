import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { generateHostInvite, praxiaLinkConfigPath } from "../electron/praxia-link/config.js";
import { buildPraxiaLinkInfo, registerPraxiaLinkIpc } from "../electron/praxia-link-info.js";

describe("praxia-link info — invitation affichée par l'hôte", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pl-info-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("expose l'invitation « code.empreinte » quand l'empreinte LAN est connue", () => {
    const { config } = generateHostInvite(dir, {
      deviceName: "Mac hôte",
      channels: { tailscale: false, lan: true },
    });
    const pin = "P".repeat(43);
    const info = buildPraxiaLinkInfo({
      configDir: dir,
      config: { ...config, lan: { bindAddress: "192.168.1.42", port: 8443, certFingerprint: pin } },
      unlocked: true,
    });
    expect(info.invitation).toBe(`${config.inviteCode}.${pin}`);
  });

  it("n'expose aucune invitation tant que l'empreinte LAN est inconnue", () => {
    const { config } = generateHostInvite(dir, {
      deviceName: "Mac hôte",
      channels: { tailscale: false, lan: true },
    });
    const info = buildPraxiaLinkInfo({ configDir: dir, config, unlocked: true });
    expect(info.invitation).toBeUndefined();
    expect(info.inviteCode).toBe(config.inviteCode);
  });
});

// Audit H1 (relecture 2026-11) : la régénération depuis l'interface passait par ce handler
// IPC et créait encore des invitations de 7 jours.
describe("praxia-link info — régénération de l'invitation par l'hôte", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pl-regen-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("praxia:link-host-regenerate-invite crée une invitation de 15 min au plus", async () => {
    generateHostInvite(dir, { deviceName: "Mac hôte", channels: { tailscale: true, lan: false } });
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    registerPraxiaLinkIpc(
      { handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => void handlers.set(channel, fn) } as never,
      {
        getConfigDir: () => dir,
        getBackendPort: () => 0,
        isUnlocked: () => true,
        getDeviceId: () => "device-host",
        getLicenseKey: () => null,
      },
    );
    const regenerate = handlers.get("praxia:link-host-regenerate-invite");
    expect(regenerate).toBeDefined();
    const before = Date.now();
    const out = (await regenerate!({})) as { ok: boolean; info: { inviteExpiresAt?: string } };
    expect(out.ok).toBe(true);
    const saved = JSON.parse(readFileSync(praxiaLinkConfigPath(dir), "utf8")) as {
      invite?: { expiresAt?: string };
      inviteExpiresAt?: string;
    };
    const expiresAt = Date.parse(saved.invite?.expiresAt ?? saved.inviteExpiresAt ?? "");
    expect(expiresAt - before).toBeLessThanOrEqual(15 * 60 * 1000 + 1000);
    expect(expiresAt - before).toBeGreaterThan(14 * 60 * 1000);
  });
});

