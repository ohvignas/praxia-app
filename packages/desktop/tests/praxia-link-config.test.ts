import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import {
  connectAsClient,
  deriveInviteCode,
  formatLinkInvitation,
  generateHostInvite,
  hashInviteToken,
  loadPraxiaLinkConfig,
  parseLinkInvitation,
  praxiaLinkConfigPath,
  savePraxiaLinkConfig,
  verifyInviteToken,
} from "../electron/praxia-link/config.js";

describe("praxia-link config", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pl-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("defaults to standalone", () => {
    expect(loadPraxiaLinkConfig(dir).role).toBe("standalone");
  });

  it("host enable stores invite hash not plaintext in file after reveal window", () => {
    const { config, inviteToken, inviteCode } = generateHostInvite(dir, {
      deviceName: "Mac Studio",
      channels: { tailscale: true, lan: true },
    });
    expect(config.role).toBe("host");
    expect(inviteCode).toHaveLength(8);
    expect(inviteToken.length).toBeGreaterThan(40);

    const file = JSON.parse(readFileSync(praxiaLinkConfigPath(dir), "utf8")) as {
      invite?: { tokenHash?: string; code?: string };
    };
    expect(file.invite?.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(file.invite?.code).toBe(inviteCode);
    expect(JSON.stringify(file)).not.toContain(inviteToken);

    const reloaded = loadPraxiaLinkConfig(dir);
    expect(reloaded.role).toBe("host");
    if (reloaded.role === "host") {
      expect(reloaded.inviteTokenPlaintext).toBeUndefined();
      expect(reloaded.inviteTokenHash).toMatch(/^[a-f0-9]{64}$/);
    }

    expect(statSync(praxiaLinkConfigPath(dir)).mode & 0o777).toBe(0o600);
  });

  it("connectAsClient persists client role config", () => {
    const config = connectAsClient(dir, {
      hostName: "Mac Studio Cabinet",
      hostUrls: { tailscale: "https://mac-studio.tail123.ts.net" },
      deviceToken: "a".repeat(43),
      certPin: "b".repeat(64),
    });
    expect(config.role).toBe("client");
    const reloaded = loadPraxiaLinkConfig(dir);
    expect(reloaded).toMatchObject({
      role: "client",
      hostName: "Mac Studio Cabinet",
      deviceToken: "a".repeat(43),
    });
  });

  it("verifyInviteToken uses timing-safe compare", () => {
    const token = "secret-token-for-test";
    const hash = hashInviteToken(token);
    expect(verifyInviteToken(hash, token)).toBe(true);
    expect(verifyInviteToken(hash, "wrong-token")).toBe(false);
    expect(deriveInviteCode(token)).toHaveLength(8);
  });

  it("savePraxiaLinkConfig round-trips standalone", () => {
    savePraxiaLinkConfig(dir, { version: 1, role: "standalone" });
    expect(loadPraxiaLinkConfig(dir).role).toBe("standalone");
  });

  it("l'invitation expire par défaut au bout de 15 minutes", () => {
    const before = Date.now();
    const { config } = generateHostInvite(dir, {
      deviceName: "Mac",
      channels: { tailscale: false, lan: true },
    });
    const ttl = new Date(config.inviteExpiresAt).getTime() - before;
    expect(ttl).toBeGreaterThan(14 * 60 * 1000);
    expect(ttl).toBeLessThanOrEqual(15 * 60 * 1000 + 5000);
  });

  it("strictApproval vaut true par défaut, seul false explicite le désactive", () => {
    const base = { deviceName: "Mac", channels: { tailscale: false, lan: true } };
    expect(generateHostInvite(dir, base).config.strictApproval).toBe(true);
    expect(generateHostInvite(dir, { ...base, strictApproval: false }).config.strictApproval).toBe(false);
    expect(generateHostInvite(dir, { ...base, strictApproval: true }).config.strictApproval).toBe(true);
  });

  it("recharge un fichier sans strictApproval en mode strict", () => {
    generateHostInvite(dir, {
      deviceName: "Mac",
      channels: { tailscale: false, lan: true },
      strictApproval: false,
    });
    const path = praxiaLinkConfigPath(dir);
    const file = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    delete file.strictApproval;
    writeFileSync(path, JSON.stringify(file));
    const reloaded = loadPraxiaLinkConfig(dir);
    expect(reloaded.role === "host" && reloaded.strictApproval).toBe(true);
  });

  it("l'invitation transporte le code et l'empreinte SPKI de l'hôte", () => {
    const pin = "A".repeat(20) + "b-_" + "9".repeat(20);
    const invitation = formatLinkInvitation("AB12CD34", pin);
    expect(invitation).toBe(`AB12CD34.${pin}`);
    expect(parseLinkInvitation(invitation)).toEqual({ code: "AB12CD34", certPin: pin });
    // Code saisi en minuscules : accepté ; l'empreinte reste sensible à la casse.
    expect(parseLinkInvitation(` ab12cd34.${pin} `)).toEqual({ code: "AB12CD34", certPin: pin });
  });

  it("une invitation sans empreinte (ancien code à 8 caractères) est refusée", () => {
    expect(() => parseLinkInvitation("AB12CD34")).toThrow("invite_missing_fingerprint");
    expect(() => parseLinkInvitation("AB12CD34.court")).toThrow("invalid_invite_format");
    expect(() => parseLinkInvitation("ABC.".concat("A".repeat(43)))).toThrow("invalid_invite_format");
  });
});
