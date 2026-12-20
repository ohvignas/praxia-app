import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type PraxiaLinkRole = "standalone" | "host" | "client";

export interface PraxiaLinkChannels {
  tailscale: boolean;
  lan: boolean;
}

export interface StandalonePraxiaLinkConfig {
  version: 1;
  role: "standalone";
}

export interface HostPraxiaLinkConfig {
  version: 1;
  role: "host";
  enabled: boolean;
  deviceName: string;
  channels: PraxiaLinkChannels;
  strictApproval: boolean;
  inviteCode: string;
  inviteTokenHash: string;
  inviteExpiresAt: string;
  /** Present only transiently when generating an invite — never persisted. */
  inviteTokenPlaintext?: string;
  lan?: {
    bindAddress?: string;
    port?: number;
    certFingerprint?: string;
  };
}

export interface ClientPraxiaLinkConfig {
  version: 1;
  role: "client";
  hostName: string;
  hostUrls: {
    tailscale?: string;
    lan?: string;
  };
  preferredChannel: "auto" | "tailscale" | "lan";
  deviceToken: string;
  certPin: string;
  pairedAt: string;
}

export type PraxiaLinkConfig =
  | StandalonePraxiaLinkConfig
  | HostPraxiaLinkConfig
  | ClientPraxiaLinkConfig;

export interface GenerateHostInviteInput {
  deviceName: string;
  channels: PraxiaLinkChannels;
  strictApproval?: boolean;
  inviteTtlMs?: number;
}

export interface ConnectAsClientInput {
  hostName: string;
  hostUrls: {
    tailscale?: string;
    lan?: string;
  };
  deviceToken: string;
  certPin: string;
  preferredChannel?: "auto" | "tailscale" | "lan";
}

interface HostInviteFile {
  code: string;
  expiresAt: string;
  tokenHash: string;
}

interface HostConfigFile {
  version: 1;
  role: "host";
  enabled: boolean;
  deviceName: string;
  channels: PraxiaLinkChannels;
  strictApproval: boolean;
  invite: HostInviteFile;
  lan?: HostPraxiaLinkConfig["lan"];
}

interface ClientConfigFile {
  version: 1;
  role: "client";
  hostName: string;
  hostUrls: ClientPraxiaLinkConfig["hostUrls"];
  preferredChannel: ClientPraxiaLinkConfig["preferredChannel"];
  deviceToken: string;
  certPin: string;
  pairedAt: string;
}

const CONFIG_FILENAME = "praxia-link.json";
export const DEFAULT_INVITE_TTL_MS = 15 * 60 * 1000;
const INVITE_CODE_LENGTH = 8;

function standaloneDefaults(): StandalonePraxiaLinkConfig {
  return { version: 1, role: "standalone" };
}

export function praxiaLinkConfigPath(configDir: string): string {
  return join(configDir, CONFIG_FILENAME);
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Human-readable invite code derived from the secret token (verification aid only). */
export function deriveInviteCode(token: string): string {
  return hashInviteToken(token).slice(0, INVITE_CODE_LENGTH).toUpperCase();
}

const SPKI_PIN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const INVITE_CODE_PATTERN = /^[A-Z0-9]{8}$/;

/**
 * Invitation transmise hors bande par l'hôte : « CODE.EMPREINTE ».
 * L'empreinte (SHA-256 de la clé publique du certificat LAN, base64url) permet
 * au poste client d'authentifier l'hôte AVANT d'envoyer quoi que ce soit.
 */
export function formatLinkInvitation(code: string, certPin: string): string {
  return `${code}.${certPin}`;
}

/** Lit une invitation saisie ; refuse l'ancien format sans empreinte. */
export function parseLinkInvitation(raw: string): { code: string; certPin: string } {
  const text = raw.trim();
  const dot = text.indexOf(".");
  if (dot === -1) {
    if (INVITE_CODE_PATTERN.test(text.toUpperCase())) throw new Error("invite_missing_fingerprint");
    throw new Error("invalid_invite_format");
  }
  const code = text.slice(0, dot).toUpperCase();
  const certPin = text.slice(dot + 1);
  if (!INVITE_CODE_PATTERN.test(code) || !SPKI_PIN_PATTERN.test(certPin)) {
    throw new Error("invalid_invite_format");
  }
  return { code, certPin };
}

export function verifyInviteToken(storedHash: string, token: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(storedHash)) return false;
  const computed = hashInviteToken(token);
  try {
    return timingSafeEqual(Buffer.from(storedHash, "hex"), Buffer.from(computed, "hex"));
  } catch {
    return false;
  }
}

function parseHostFile(raw: HostConfigFile): HostPraxiaLinkConfig | null {
  if (raw.version !== 1 || raw.role !== "host") return null;
  if (typeof raw.deviceName !== "string" || !raw.deviceName.trim()) return null;
  if (typeof raw.invite?.tokenHash !== "string" || !/^[a-f0-9]{64}$/.test(raw.invite.tokenHash)) {
    return null;
  }
  if (typeof raw.invite.code !== "string" || raw.invite.code.length !== INVITE_CODE_LENGTH) {
    return null;
  }
  if (typeof raw.invite.expiresAt !== "string") return null;

  return {
    version: 1,
    role: "host",
    enabled: raw.enabled === true,
    deviceName: raw.deviceName.trim(),
    channels: {
      tailscale: raw.channels?.tailscale === true,
      lan: raw.channels?.lan === true,
    },
    strictApproval: raw.strictApproval !== false,
    inviteCode: raw.invite.code,
    inviteTokenHash: raw.invite.tokenHash,
    inviteExpiresAt: raw.invite.expiresAt,
    ...(raw.lan ? { lan: raw.lan } : {}),
  };
}

function parseClientFile(raw: ClientConfigFile): ClientPraxiaLinkConfig | null {
  if (raw.version !== 1 || raw.role !== "client") return null;
  if (typeof raw.hostName !== "string" || !raw.hostName.trim()) return null;
  if (typeof raw.deviceToken !== "string" || raw.deviceToken.length < 32) return null;
  if (typeof raw.certPin !== "string" || !raw.certPin.trim()) return null;
  if (typeof raw.pairedAt !== "string") return null;

  const preferredChannel =
    raw.preferredChannel === "tailscale" || raw.preferredChannel === "lan"
      ? raw.preferredChannel
      : "auto";

  const hostUrls: ClientPraxiaLinkConfig["hostUrls"] = {};
  if (typeof raw.hostUrls?.tailscale === "string" && raw.hostUrls.tailscale.trim()) {
    hostUrls.tailscale = raw.hostUrls.tailscale.trim();
  }
  if (typeof raw.hostUrls?.lan === "string" && raw.hostUrls.lan.trim()) {
    hostUrls.lan = raw.hostUrls.lan.trim();
  }
  if (!hostUrls.tailscale && !hostUrls.lan) return null;

  return {
    version: 1,
    role: "client",
    hostName: raw.hostName.trim(),
    hostUrls,
    preferredChannel,
    deviceToken: raw.deviceToken,
    certPin: raw.certPin.trim(),
    pairedAt: raw.pairedAt,
  };
}

export function loadPraxiaLinkConfig(configDir: string): PraxiaLinkConfig {
  const configPath = praxiaLinkConfigPath(configDir);
  if (!existsSync(configPath)) return standaloneDefaults();

  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
    if (parsed.version !== 1) return standaloneDefaults();

    if (parsed.role === "host") {
      return parseHostFile(parsed as unknown as HostConfigFile) ?? standaloneDefaults();
    }
    if (parsed.role === "client") {
      return parseClientFile(parsed as unknown as ClientConfigFile) ?? standaloneDefaults();
    }
    if (parsed.role === "standalone") {
      return standaloneDefaults();
    }
    return standaloneDefaults();
  } catch {
    return standaloneDefaults();
  }
}

function hostConfigToFile(config: HostPraxiaLinkConfig): HostConfigFile {
  return {
    version: 1,
    role: "host",
    enabled: config.enabled,
    deviceName: config.deviceName,
    channels: config.channels,
    strictApproval: config.strictApproval,
    invite: {
      code: config.inviteCode,
      expiresAt: config.inviteExpiresAt,
      tokenHash: config.inviteTokenHash,
    },
    ...(config.lan ? { lan: config.lan } : {}),
  };
}

function clientConfigToFile(config: ClientPraxiaLinkConfig): ClientConfigFile {
  return {
    version: 1,
    role: "client",
    hostName: config.hostName,
    hostUrls: config.hostUrls,
    preferredChannel: config.preferredChannel,
    deviceToken: config.deviceToken,
    certPin: config.certPin,
    pairedAt: config.pairedAt,
  };
}

export function savePraxiaLinkConfig(configDir: string, config: PraxiaLinkConfig): void {
  let payload: HostConfigFile | ClientConfigFile | StandalonePraxiaLinkConfig;

  if (config.role === "host") {
    payload = hostConfigToFile(config);
  } else if (config.role === "client") {
    payload = clientConfigToFile(config);
  } else {
    payload = standaloneDefaults();
  }

  writeFileSync(praxiaLinkConfigPath(configDir), JSON.stringify(payload, null, 2), { mode: 0o600 });
}

function inviteExpiresAt(ttlMs: number): string {
  return new Date(Date.now() + ttlMs).toISOString();
}

export function generateHostInvite(
  configDir: string,
  input: GenerateHostInviteInput,
): { config: HostPraxiaLinkConfig; inviteToken: string; inviteCode: string } {
  const inviteToken = randomBytes(32).toString("base64url");
  const inviteCode = deriveInviteCode(inviteToken);
  const inviteTokenHash = hashInviteToken(inviteToken);
  const ttlMs = input.inviteTtlMs ?? DEFAULT_INVITE_TTL_MS;

  const config: HostPraxiaLinkConfig = {
    version: 1,
    role: "host",
    enabled: true,
    deviceName: input.deviceName.trim(),
    channels: {
      tailscale: input.channels.tailscale === true,
      lan: input.channels.lan === true,
    },
    strictApproval: input.strictApproval !== false,
    inviteCode,
    inviteTokenHash,
    inviteExpiresAt: inviteExpiresAt(ttlMs),
  };

  savePraxiaLinkConfig(configDir, config);

  return { config, inviteToken, inviteCode };
}

export function connectAsClient(
  configDir: string,
  input: ConnectAsClientInput,
): ClientPraxiaLinkConfig {
  const hostUrls: ClientPraxiaLinkConfig["hostUrls"] = {};
  if (input.hostUrls.tailscale?.trim()) hostUrls.tailscale = input.hostUrls.tailscale.trim();
  if (input.hostUrls.lan?.trim()) hostUrls.lan = input.hostUrls.lan.trim();
  if (!hostUrls.tailscale && !hostUrls.lan) {
    throw new Error("At least one host URL (tailscale or lan) is required");
  }

  const config: ClientPraxiaLinkConfig = {
    version: 1,
    role: "client",
    hostName: input.hostName.trim(),
    hostUrls,
    preferredChannel: input.preferredChannel ?? "auto",
    deviceToken: input.deviceToken,
    certPin: input.certPin.trim(),
    pairedAt: new Date().toISOString(),
  };

  savePraxiaLinkConfig(configDir, config);
  return config;
}
