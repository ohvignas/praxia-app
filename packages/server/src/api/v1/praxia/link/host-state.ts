import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export interface HostLinkChannels {
  tailscale: boolean;
  lan: boolean;
}

export interface HostLinkInvite {
  code: string;
  expiresAt: string;
  tokenHash: string;
}

export interface HostLinkState {
  enabled: boolean;
  deviceName: string;
  channels: HostLinkChannels;
  strictApproval: boolean;
  invite: HostLinkInvite;
  lanUrl?: string;
  lan?: {
    certFingerprint?: string;
  };
}

const INVITE_CODE_LENGTH = 8;
/** Invitation courte : 15 min (audit H1 2026-11). Elle est aussi à usage unique (cf. handlers). */
const DEFAULT_INVITE_TTL_MS = 15 * 60 * 1000;
/** Tolérance d'horloge sur la durée maximale d'une invitation. */
const INVITE_CLOCK_SKEW_MS = 60 * 1000;

/**
 * Une invitation n'est valable que si elle expire dans le futur ET au plus 15 min (+ marge)
 * après maintenant. Plafonner à la vérification, pas seulement à la création, neutralise les
 * invitations de 7 jours émises avant la mise à jour et tout futur chemin de création trop long.
 */
function inviteWithinLifetime(expiresAt: string, now = Date.now()): boolean {
  const expires = Date.parse(expiresAt);
  if (!Number.isFinite(expires)) return false;
  return now < expires && expires <= now + DEFAULT_INVITE_TTL_MS + INVITE_CLOCK_SKEW_MS;
}

let inMemoryState: HostLinkState | null | undefined;

export function setInMemoryHostState(state: HostLinkState | null): void {
  inMemoryState = state;
}

export function clearInMemoryHostState(): void {
  inMemoryState = undefined;
}

function defaultHostState(): HostLinkState {
  const expiresAt = new Date(Date.now() + DEFAULT_INVITE_TTL_MS).toISOString();
  return {
    enabled: false,
    deviceName: "",
    channels: { tailscale: false, lan: false },
    strictApproval: true,
    invite: {
      code: "00000000".slice(0, INVITE_CODE_LENGTH),
      expiresAt,
      tokenHash: createHash("sha256").update("unset").digest("hex"),
    },
  };
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.toUpperCase(), "utf8");
  const bufB = Buffer.from(b.toUpperCase(), "utf8");
  if (bufA.length !== bufB.length) {
    timingSafeEqual(bufA, bufA);
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function deriveInviteCode(token: string): string {
  return hashInviteToken(token).slice(0, INVITE_CODE_LENGTH).toUpperCase();
}

function resolveHostStatePath(): string | null {
  const path = process.env.PRAXIA_LINK_HOST_STATE_FILE?.trim();
  return path || null;
}

function parseHostState(raw: unknown): HostLinkState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const item = raw as Record<string, unknown>;
  const invite = item.invite;
  if (typeof invite !== "object" || invite === null) return null;
  const inviteObj = invite as Record<string, unknown>;
  const tokenHash = inviteObj.tokenHash;
  const code = inviteObj.code;
  const expiresAt = inviteObj.expiresAt;
  if (typeof tokenHash !== "string" || !/^[a-f0-9]{64}$/.test(tokenHash)) return null;
  if (typeof code !== "string" || code.length !== INVITE_CODE_LENGTH) return null;
  if (typeof expiresAt !== "string") return null;

  const channelsRaw = item.channels;
  const channels =
    typeof channelsRaw === "object" && channelsRaw !== null
      ? {
          tailscale: (channelsRaw as HostLinkChannels).tailscale === true,
          lan: (channelsRaw as HostLinkChannels).lan === true,
        }
      : { tailscale: false, lan: false };

  let lan: HostLinkState["lan"];
  if (typeof item.lan === "object" && item.lan !== null) {
    const fp = (item.lan as { certFingerprint?: unknown }).certFingerprint;
    lan = typeof fp === "string" && fp.length > 0 ? { certFingerprint: fp } : undefined;
  }

  const lanUrlRaw = item.lanUrl;
  const lanUrl =
    typeof lanUrlRaw === "string" && lanUrlRaw.trim().length > 0 ? lanUrlRaw.trim() : undefined;

  return {
    enabled: item.enabled === true,
    deviceName: typeof item.deviceName === "string" ? item.deviceName.trim() : "",
    channels,
    // Approbation manuelle par défaut : seul un `false` explicite la désactive.
    strictApproval: item.strictApproval !== false,
    invite: { code, expiresAt, tokenHash },
    ...(lanUrl ? { lanUrl } : {}),
    ...(lan ? { lan } : {}),
  };
}

export function readHostState(): HostLinkState {
  if (inMemoryState !== undefined) {
    return inMemoryState ?? defaultHostState();
  }
  const path = resolveHostStatePath();
  if (!path || !existsSync(path)) return defaultHostState();
  try {
    const parsed = parseHostState(JSON.parse(readFileSync(path, "utf8")) as unknown);
    return parsed ?? defaultHostState();
  } catch {
    return defaultHostState();
  }
}

export function writeHostState(state: HostLinkState): void {
  if (inMemoryState !== undefined) {
    inMemoryState = state;
    return;
  }
  const path = resolveHostStatePath();
  if (!path) {
    throw new Error("PRAXIA_LINK_HOST_STATE_FILE is not configured");
  }
  writeFileSync(path, JSON.stringify(state, null, 2), { mode: 0o600 });
}

export function verifyInviteToken(plaintextToken: string): boolean {
  const state = readHostState();
  const storedHash = state.invite.tokenHash;
  if (!/^[a-f0-9]{64}$/.test(storedHash)) return false;
  if (!inviteWithinLifetime(state.invite.expiresAt)) return false;
  const computed = hashInviteToken(plaintextToken);
  try {
    return timingSafeEqual(Buffer.from(storedHash, "hex"), Buffer.from(computed, "hex"));
  } catch {
    return false;
  }
}

/** `invalid` si le code ne correspond pas (l'expiration ne fuit pas), `expired` s'il est hors durée. */
export function checkInviteCode(code: string): "ok" | "invalid" | "expired" {
  const state = readHostState();
  if (!timingSafeStringEqual(state.invite.code, code)) return "invalid";
  return inviteWithinLifetime(state.invite.expiresAt) ? "ok" : "expired";
}

export function verifyInviteCode(code: string): boolean {
  return checkInviteCode(code) === "ok";
}

export function generateHostInvite(ttlMs = DEFAULT_INVITE_TTL_MS): {
  inviteToken: string;
  inviteCode: string;
  tokenHash: string;
  expiresAt: string;
} {
  const inviteToken = randomBytes(32).toString("base64url");
  const inviteCode = deriveInviteCode(inviteToken);
  const tokenHash = hashInviteToken(inviteToken);
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  return { inviteToken, inviteCode, tokenHash, expiresAt };
}
