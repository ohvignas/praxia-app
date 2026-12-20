import { createHash, randomBytes } from "node:crypto";

import type { LinkStore, LinkPairedDevice } from "../../../../persistence/link-store.js";
import {
  authenticate,
  praxiaError,
  requireHostIdentity,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import {
  generateHostInvite,
  checkInviteCode,
  readHostState,
  verifyInviteToken,
  writeHostState,
  type HostLinkState,
} from "./host-state.js";
import { verifyPairProof } from "./pair-proof.js";
import { isPairingLocked, recordPairFailure } from "./pair-rate-limit.js";

const SERVER_VERSION = "0.1.0";

export interface LinkPairRequest {
  inviteCode: string;
  deviceId: string;
  deviceLabel: string;
  sub: string;
  seat: number;
  nonce: string;
  proof: string;
  /** Jeton d'invitation complet (32 octets), si le flux le transporte : alors vérifié. */
  inviteToken?: string;
}

export interface LinkPairResponse {
  deviceToken: string;
  status: "pending" | "active";
  hostUrls?: { tailscale?: string; lan?: string };
  certPin?: string;
}

export interface HostStatusDto {
  enabled: boolean;
  deviceName: string;
  channels: HostLinkState["channels"];
  strictApproval: boolean;
  invite: {
    code: string;
    expiresAt: string;
  };
  lanCertFingerprint?: string;
}

function hashDeviceToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function requireLinkStore(ctx: PraxiaHandlerContext): LinkStore | null {
  return ctx.linkStore ?? null;
}

/** Routes `/v1/link/host/*` : réservées au poste hôte (un poste Link → 403). */
async function authOrFail(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<never> | null> {
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  return null;
}

function resolveHostLicenseKey(ctx: PraxiaHandlerContext): string | null {
  if (ctx.resolveHostLicenseKey) return ctx.resolveHostLicenseKey();
  return process.env.PRAXIA_LICENSE_KEY?.trim() || null;
}

function parsePairBody(body: unknown): LinkPairRequest | null {
  if (typeof body !== "object" || body === null) return null;
  const item = body as Record<string, unknown>;
  const inviteCode = item.inviteCode;
  const deviceId = item.deviceId;
  const deviceLabel = item.deviceLabel;
  const sub = item.sub;
  const seat = item.seat;
  const nonce = item.nonce;
  const proof = item.proof;
  if (typeof inviteCode !== "string" || inviteCode.length !== 8) return null;
  if (typeof deviceId !== "string" || deviceId.length < 4) return null;
  if (typeof deviceLabel !== "string" || !deviceLabel.trim()) return null;
  if (typeof sub !== "string" || !sub.trim()) return null;
  if (typeof seat !== "number" || !Number.isSafeInteger(seat) || seat < 1) return null;
  if (typeof nonce !== "string" || nonce.length < 8) return null;
  if (typeof proof !== "string" || proof.length < 8) return null;
  const inviteToken = item.inviteToken;
  if (inviteToken !== undefined && (typeof inviteToken !== "string" || !inviteToken)) return null;
  return {
    inviteCode: inviteCode.toUpperCase(),
    deviceId,
    deviceLabel: deviceLabel.trim(),
    sub,
    seat,
    nonce,
    proof,
    ...(inviteToken !== undefined ? { inviteToken } : {}),
  };
}

/** Révoque les autres lignes non révoquées du même poste (ré-appairage), à l'approbation seulement. */
function revokeOtherRows(store: LinkStore, deviceId: string, keepRowId: string): void {
  for (const device of store.listDevices()) {
    if (device.device_id === deviceId && device.id !== keepRowId && device.status !== "revoked") {
      store.revokeDevice(device.id);
    }
  }
}

function toHostStatusDto(state: HostLinkState): HostStatusDto {
  return {
    enabled: state.enabled,
    deviceName: state.deviceName,
    channels: state.channels,
    strictApproval: state.strictApproval,
    invite: {
      code: state.invite.code,
      expiresAt: state.invite.expiresAt,
    },
    ...(state.lan?.certFingerprint ? { lanCertFingerprint: state.lan.certFingerprint } : {}),
  };
}

function toDeviceDto(device: LinkPairedDevice) {
  return {
    id: device.id,
    device_id: device.device_id,
    device_label: device.device_label,
    license_sub: device.license_sub,
    license_seat: device.license_seat,
    status: device.status,
    paired_at: device.paired_at,
    last_seen_at: device.last_seen_at,
    revoked_at: device.revoked_at,
  };
}

export function handleLinkPair(
  body: unknown,
  ctx: PraxiaHandlerContext,
): PraxiaOutcome<LinkPairResponse> {
  const store = requireLinkStore(ctx);
  if (!store) {
    return praxiaError(500, "api_error", "link_store_unavailable");
  }

  const parsed = parsePairBody(body);
  if (!parsed) {
    return praxiaError(400, "invalid_request_error", "invalid_pair_request");
  }

  const hostState = readHostState();
  if (!hostState.enabled) {
    return praxiaError(403, "invalid_request_error", "host_not_enabled");
  }

  const inviteHash = hostState.invite.tokenHash;
  if (isPairingLocked(inviteHash)) {
    store.appendAudit("pair_rejected", parsed.deviceId, "pairing_locked");
    return praxiaError(403, "invalid_request_error", "pairing_locked");
  }

  const reject = (reason: "invalid_invite" | "invite_expired" | "invalid_proof", detail: string = reason) => {
    store.appendAudit("pair_rejected", parsed.deviceId, detail);
    recordPairFailure(inviteHash);
    if (isPairingLocked(inviteHash)) {
      // Plafond atteint : l'invitation en cours est grillée ; en régénérer une lève le verrou.
      store.markInviteConsumed(inviteHash);
      store.appendAudit("pairing_locked");
    }
    return praxiaError(403, "invalid_request_error", reason);
  };

  // Invitation : code valide, non expiré, et jamais encore utilisé (usage unique).
  const inviteCheck = checkInviteCode(parsed.inviteCode);
  if (inviteCheck === "invalid") return reject("invalid_invite");
  if (inviteCheck === "expired") return reject("invite_expired");
  if (store.isInviteConsumed(inviteHash)) return reject("invalid_invite", "invite_consumed");
  // Jeton fort : vérifié dès que le client le fournit.
  const inviteTokenVerified = parsed.inviteToken !== undefined;
  if (inviteTokenVerified && !verifyInviteToken(parsed.inviteToken!)) {
    return reject("invalid_invite", "invalid_invite_token");
  }

  const hostLicenseKey = resolveHostLicenseKey(ctx);
  if (!hostLicenseKey) {
    return praxiaError(500, "api_error", "host_license_unavailable");
  }

  const proofLevel = verifyPairProof({
    hostLicenseKey,
    clientSub: parsed.sub,
    clientSeat: parsed.seat,
    deviceId: parsed.deviceId,
    nonce: parsed.nonce,
    proof: parsed.proof,
  });
  if (proofLevel === null) return reject("invalid_proof");

  const deviceToken = randomBytes(32).toString("base64url");
  const tokenHash = hashDeviceToken(deviceToken);
  const pending = store.createPendingDevice({
    device_id: parsed.deviceId,
    device_label: parsed.deviceLabel,
    license_sub: parsed.sub,
    license_seat: parsed.seat,
    token_hash: tokenHash,
  });
  store.markInviteConsumed(inviteHash, parsed.deviceId);

  // Approbation automatique seulement si l'hôte l'a permise ET que le poste a prouvé autre
  // chose que le code court : preuve forte, ou jeton d'invitation complet. Une preuve « faible »
  // (n'importe quelle chaîne de 16 caractères + le `sub`, lisible dans toute clé du cabinet)
  // reste en attente d'approbation manuelle.
  let status: "pending" | "active" = "pending";
  if (!hostState.strictApproval && (proofLevel === "strong" || inviteTokenVerified)) {
    revokeOtherRows(store, parsed.deviceId, pending.id);
    const approved = store.approveDevice(pending.id);
    if (approved) status = "active";
  }

  const auditEvent =
    status === "pending"
      ? "pair_requested"
      : proofLevel === "strong"
        ? "pair_approved_strong"
        : "pair_approved_invite_token";
  store.appendAudit(auditEvent, parsed.deviceId);

  const tailscaleUrl = process.env.PRAXIA_LINK_TAILSCALE_URL?.trim();
  const lanUrl =
    process.env.PRAXIA_LINK_LAN_URL?.trim() || hostState.lanUrl?.trim();
  const hostUrls: LinkPairResponse["hostUrls"] = {};
  if (hostState.channels.tailscale && tailscaleUrl) hostUrls.tailscale = tailscaleUrl;
  if (hostState.channels.lan && lanUrl) hostUrls.lan = lanUrl;

  return {
    ok: true,
    status: 201,
    body: {
      deviceToken,
      status,
      ...(Object.keys(hostUrls).length > 0 ? { hostUrls } : {}),
      ...(hostState.lan?.certFingerprint ? { certPin: hostState.lan.certFingerprint } : {}),
    },
  };
}

export async function handleLinkPing(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ ok: true; version: string }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;

  const store = requireLinkStore(ctx);
  if (!store) {
    return praxiaError(500, "api_error", "link_store_unavailable");
  }

  const token = bearer?.trim();
  if (!token) {
    return praxiaError(401, "authentication_error", "Invalid or missing Bearer token");
  }

  const device = store.findByTokenHash(hashDeviceToken(token));
  if (!device) {
    return praxiaError(401, "authentication_error", "Invalid or missing Bearer token");
  }

  const oneHourMs = 60 * 60 * 1000;
  const shouldAuditConnected =
    device.last_seen_at === null ||
    Date.now() - new Date(device.last_seen_at).getTime() > oneHourMs;

  store.touchLastSeen(device.device_id);
  if (shouldAuditConnected) {
    store.appendAudit("client_connected", device.device_id);
  }

  return { ok: true, status: 200, body: { ok: true, version: SERVER_VERSION } };
}

export async function handleGetLinkHostStatus(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<HostStatusDto>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;
  return { ok: true, status: 200, body: toHostStatusDto(readHostState()) };
}

export async function handleEnableLinkHost(
  body: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<HostStatusDto & { inviteToken?: string }>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;

  if (typeof body !== "object" || body === null) {
    return praxiaError(400, "invalid_request_error", "invalid_request");
  }
  const item = body as Record<string, unknown>;
  const deviceName = typeof item.deviceName === "string" ? item.deviceName.trim() : "";
  if (!deviceName) {
    return praxiaError(400, "invalid_request_error", "deviceName_required");
  }

  const channelsRaw = item.channels;
  const channels =
    typeof channelsRaw === "object" && channelsRaw !== null
      ? {
          tailscale: (channelsRaw as { tailscale?: unknown }).tailscale === true,
          lan: (channelsRaw as { lan?: unknown }).lan === true,
        }
      : { tailscale: true, lan: false };

  // Approbation manuelle par défaut : seul un `false` explicite la désactive.
  const strictApproval = item.strictApproval !== false;
  const invite = generateHostInvite();
  const state: HostLinkState = {
    enabled: true,
    deviceName,
    channels,
    strictApproval,
    invite: {
      code: invite.inviteCode,
      expiresAt: invite.expiresAt,
      tokenHash: invite.tokenHash,
    },
  };

  try {
    writeHostState(state);
  } catch (err) {
    return praxiaError(
      500,
      "api_error",
      err instanceof Error ? err.message : "host_state_write_failed",
    );
  }

  const store = requireLinkStore(ctx);
  if (!store) {
    return praxiaError(500, "api_error", "link_store_unavailable");
  }
  store.appendAudit("host_enabled");

  return {
    ok: true,
    status: 200,
    body: { ...toHostStatusDto(state), inviteToken: invite.inviteToken },
  };
}

export async function handleRegenerateLinkHostInvite(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<HostStatusDto & { inviteToken: string }>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;

  const current = readHostState();
  if (!current.enabled) {
    return praxiaError(403, "invalid_request_error", "host_not_enabled");
  }

  const invite = generateHostInvite();
  const next: HostLinkState = {
    ...current,
    invite: {
      code: invite.inviteCode,
      expiresAt: invite.expiresAt,
      tokenHash: invite.tokenHash,
    },
  };

  try {
    writeHostState(next);
  } catch (err) {
    return praxiaError(
      500,
      "api_error",
      err instanceof Error ? err.message : "host_state_write_failed",
    );
  }

  const store = requireLinkStore(ctx);
  if (!store) {
    return praxiaError(500, "api_error", "link_store_unavailable");
  }
  store.appendAudit("invite_created");

  return {
    ok: true,
    status: 200,
    body: { ...toHostStatusDto(next), inviteToken: invite.inviteToken },
  };
}

export async function handlePatchLinkHostChannels(
  body: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<HostStatusDto>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;

  if (typeof body !== "object" || body === null) {
    return praxiaError(400, "invalid_request_error", "invalid_request");
  }

  const current = readHostState();
  const item = body as Record<string, unknown>;
  const next: HostLinkState = {
    ...current,
    channels: {
      tailscale:
        item.tailscale !== undefined
          ? item.tailscale === true
          : current.channels.tailscale,
      lan: item.lan !== undefined ? item.lan === true : current.channels.lan,
    },
    strictApproval:
      item.strictApproval !== undefined ? item.strictApproval === true : current.strictApproval,
  };

  if (typeof item.certFingerprint === "string" && item.certFingerprint.trim()) {
    next.lan = { ...next.lan, certFingerprint: item.certFingerprint.trim() };
  }

  try {
    writeHostState(next);
  } catch (err) {
    return praxiaError(
      500,
      "api_error",
      err instanceof Error ? err.message : "host_state_write_failed",
    );
  }

  return { ok: true, status: 200, body: toHostStatusDto(next) };
}

export async function handleListLinkHostDevices(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ devices: ReturnType<typeof toDeviceDto>[] }>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;

  const store = requireLinkStore(ctx);
  if (!store) {
    return praxiaError(500, "api_error", "link_store_unavailable");
  }

  return {
    ok: true,
    status: 200,
    body: { devices: store.listDevices().map(toDeviceDto) },
  };
}

export async function handleApproveLinkHostDevice(
  deviceRowId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ device: ReturnType<typeof toDeviceDto> }>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;

  const store = requireLinkStore(ctx);
  if (!store) {
    return praxiaError(500, "api_error", "link_store_unavailable");
  }

  const approved = store.approveDevice(deviceRowId);
  if (!approved) {
    return praxiaError(404, "invalid_request_error", "device_not_found_or_not_pending");
  }
  // Ré-appairage : l'ancien jeton du même poste n'est révoqué qu'une fois le nouveau approuvé.
  revokeOtherRows(store, approved.device_id, approved.id);

  store.appendAudit("pair_approved", approved.device_id);
  return { ok: true, status: 200, body: { device: toDeviceDto(approved) } };
}

export async function handleRevokeLinkHostDevice(
  deviceRowId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ device: ReturnType<typeof toDeviceDto> }>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;

  const store = requireLinkStore(ctx);
  if (!store) {
    return praxiaError(500, "api_error", "link_store_unavailable");
  }

  const revoked = store.revokeDevice(deviceRowId);
  if (!revoked) {
    return praxiaError(404, "invalid_request_error", "device_not_found");
  }

  store.appendAudit("pair_revoked", revoked.device_id);
  return { ok: true, status: 200, body: { device: toDeviceDto(revoked) } };
}

export async function handleListLinkHostAudit(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  limit = 50,
): Promise<PraxiaOutcome<{ entries: Array<{ id: number; event_type: string; device_id: string | null; detail: string | null; created_at: string }> }>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;

  const store = requireLinkStore(ctx);
  if (!store) {
    return praxiaError(500, "api_error", "link_store_unavailable");
  }

  return {
    ok: true,
    status: 200,
    body: { entries: store.listAudit(limit) },
  };
}

export async function handleUnlinkClient(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<undefined>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  return { ok: true, status: 204, body: undefined };
}

export { hashDeviceToken };
