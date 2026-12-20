import { randomBytes } from "node:crypto";
import * as os from "node:os";
import type { IpcMain } from "electron";
import type { TailscaleServeStatus, TailscaleStatus } from "./praxia-link/tailscale-serve.js";
import {
  detectLanBindAddress,
  isClientMode,
  persistHostLanPin,
  pingClientHost,
  resolveClientHostUrl,
  startHostGateways,
  stopHostGateways,
  syncHostStateFile,
  isHostMode,
  type HostLinkStateFile,
} from "./praxia-link/runtime.js";
import {
  connectAsClient,
  DEFAULT_INVITE_TTL_MS,
  deriveInviteCode,
  formatLinkInvitation,
  generateHostInvite,
  hashInviteToken,
  loadPraxiaLinkConfig,
  savePraxiaLinkConfig,
  type ClientPraxiaLinkConfig,
  type HostPraxiaLinkConfig,
  type PraxiaLinkConfig,
  type PraxiaLinkRole,
} from "./praxia-link/config.js";
import { pairWithInvite } from "./praxia-link/pairing-client.js";

const DEFAULT_LAN_PORT = 8443;

export type PraxiaLinkConnectionStatus =
  | "standalone"
  | "locked"
  | "connected"
  | "disconnected"
  | "host_ready"
  | "host_disabled";

export interface PraxiaLinkInfo {
  role: PraxiaLinkRole;
  unlocked: boolean;
  connectionStatus: PraxiaLinkConnectionStatus;
  docsPath: string;
  hostName?: string;
  hostUrl?: string;
  preferredChannel?: ClientPraxiaLinkConfig["preferredChannel"];
  pairedAt?: string;
  enabled?: boolean;
  deviceName?: string;
  channels?: HostPraxiaLinkConfig["channels"];
  strictApproval?: boolean;
  inviteCode?: string;
  /** Invitation à transmettre au poste client : « CODE.EMPREINTE » (absente tant que l'empreinte LAN est inconnue). */
  invitation?: string;
  inviteExpiresAt?: string;
  tailscale?: TailscaleStatus;
  serve?: TailscaleServeStatus;
  hostStateConfigured?: boolean;
  lanBindAddress?: string;
  lanPort?: number;
}

export function buildPraxiaLinkInfo(opts: {
  configDir: string;
  config?: PraxiaLinkConfig;
  unlocked: boolean;
  clientSessionLocked?: boolean;
  tailscale?: TailscaleStatus;
  serve?: TailscaleServeStatus;
}): PraxiaLinkInfo {
  const config = opts.config ?? loadPraxiaLinkConfig(opts.configDir);
  const base: PraxiaLinkInfo = {
    role: config.role,
    unlocked: opts.unlocked,
    connectionStatus: "standalone",
    docsPath: "docs/ops/praxia-link-setup.md",
  };

  if (isClientMode(config)) {
    const locked = opts.clientSessionLocked === true || !opts.unlocked;
    let hostUrl: string | undefined;
    try {
      hostUrl = resolveClientHostUrl(config);
    } catch {
      hostUrl = undefined;
    }
    return {
      ...base,
      hostName: config.hostName,
      ...(hostUrl ? { hostUrl } : {}),
      preferredChannel: config.preferredChannel,
      pairedAt: config.pairedAt,
      connectionStatus: locked ? "locked" : hostUrl ? "connected" : "disconnected",
    };
  }

  if (config.role === "host") {
    const lanBindAddress = config.lan?.bindAddress ?? detectLanBindAddress() ?? undefined;
    const lanPort = config.lan?.port ?? (lanBindAddress ? 8443 : undefined);
    return {
      ...base,
      enabled: config.enabled,
      deviceName: config.deviceName,
      channels: config.channels,
      strictApproval: config.strictApproval,
      inviteCode: config.inviteCode,
      ...(config.inviteCode && config.lan?.certFingerprint
        ? { invitation: formatLinkInvitation(config.inviteCode, config.lan.certFingerprint) }
        : {}),
      inviteExpiresAt: config.inviteExpiresAt,
      ...(opts.tailscale ? { tailscale: opts.tailscale } : {}),
      ...(opts.serve ? { serve: opts.serve } : {}),
      hostStateConfigured: isHostMode(config),
      ...(lanBindAddress ? { lanBindAddress } : {}),
      ...(lanPort !== undefined ? { lanPort } : {}),
      connectionStatus: !config.enabled
        ? "host_disabled"
        : opts.unlocked
          ? "host_ready"
          : "locked",
    };
  }

  if (config.role === "standalone") {
    const lanBindAddress = detectLanBindAddress() ?? undefined;
    return {
      ...base,
      ...(lanBindAddress ? { lanBindAddress, lanPort: 8443 } : {}),
    };
  }

  return base;
}

export type { HostLinkStateFile, PraxiaLinkConfig };

export interface PraxiaLinkIpcDeps {
  getConfigDir: () => string;
  getBackendPort: () => number;
  /** Session Link déverrouillée : coffre hôte déchiffré, ou session client Touch ID passée. */
  isUnlocked: () => boolean;
  getDeviceId: () => string;
  getLicenseKey: () => string | null;
}

/** Enregistre les handlers IPC Praxia Link (Réglages → Comptes connectés + onboarding). */
export function registerPraxiaLinkIpc(ipc: Pick<IpcMain, "handle">, deps: PraxiaLinkIpcDeps): void {
  const info = (config?: PraxiaLinkConfig) =>
    buildPraxiaLinkInfo({
      configDir: deps.getConfigDir(),
      ...(config ? { config } : {}),
      unlocked: deps.isUnlocked(),
    });

  ipc.handle("praxia:link-get-info", () => info());

  ipc.handle("praxia:link-host-enable", async (_event, raw: unknown) => {
    if (!deps.isUnlocked()) return { ok: false as const, reason: "locked" };
    const configDir = deps.getConfigDir();
    const input = (raw ?? {}) as {
      deviceName?: unknown;
      bindAddress?: unknown;
      port?: unknown;
      channels?: { tailscale?: unknown; lan?: unknown };
      strictApproval?: unknown;
    };
    const deviceName =
      typeof input.deviceName === "string" && input.deviceName.trim()
        ? input.deviceName.trim()
        : os.hostname();
    const channels = {
      tailscale: input.channels?.tailscale === true,
      lan: input.channels?.lan === true,
    };
    const strictApproval = input.strictApproval !== false;

    const { config: generated, inviteToken, inviteCode } = generateHostInvite(configDir, {
      deviceName,
      channels,
      strictApproval,
    });

    let config: HostPraxiaLinkConfig = generated;
    let warning: string | undefined;
    if (channels.lan) {
      const bindAddress =
        typeof input.bindAddress === "string" && input.bindAddress.trim()
          ? input.bindAddress.trim()
          : (detectLanBindAddress() ?? undefined);
      if (!bindAddress) {
        warning = "no_lan_interface";
        config = { ...config, channels: { ...config.channels, lan: false } };
      } else {
        const port =
          typeof input.port === "number" && Number.isFinite(input.port) ? input.port : DEFAULT_LAN_PORT;
        config = { ...config, lan: { bindAddress, port } };
      }
      savePraxiaLinkConfig(configDir, config);
    }

    syncHostStateFile(configDir, config);
    const gateways = await startHostGateways(config, deps.getBackendPort(), configDir);
    if (gateways.spkiPin) {
      config = persistHostLanPin(configDir, config, gateways.spkiPin);
    }

    return {
      ok: true as const,
      inviteToken,
      inviteCode,
      info: info(config),
      ...(warning ? { warning } : {}),
    };
  });

  ipc.handle("praxia:link-host-disable", async () => {
    const configDir = deps.getConfigDir();
    const config = loadPraxiaLinkConfig(configDir);
    await stopHostGateways(config);
    savePraxiaLinkConfig(configDir, { version: 1, role: "standalone" });
    return { ok: true as const, info: info() };
  });

  ipc.handle("praxia:link-pair", async (_event, raw: unknown) => {
    const configDir = deps.getConfigDir();
    const body = raw as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return { ok: false as const, reason: "invalid_request" };
    }

    if (typeof body.inviteCode === "string") {
      if (typeof body.hostUrl !== "string" || !body.hostUrl.trim()) {
        return { ok: false as const, reason: "invalid_request" };
      }
      const licenseKey = deps.getLicenseKey();
      if (!licenseKey) return { ok: false as const, reason: "no_license" };
      try {
        await pairWithInvite({
          hostUrl: body.hostUrl,
          inviteCode: body.inviteCode,
          licenseKey,
          deviceId: deps.getDeviceId(),
          configDir,
        });
        return { ok: true as const, info: info() };
      } catch (err) {
        return { ok: false as const, reason: err instanceof Error ? err.message : "pair_failed" };
      }
    }

    if (
      typeof body.hostName === "string" &&
      typeof body.deviceToken === "string" &&
      typeof body.certPin === "string"
    ) {
      connectAsClient(configDir, {
        hostName: body.hostName,
        hostUrls: (body.hostUrls as { tailscale?: string; lan?: string } | undefined) ?? {},
        deviceToken: body.deviceToken,
        certPin: body.certPin,
        ...(body.preferredChannel === "tailscale" || body.preferredChannel === "lan"
          ? { preferredChannel: body.preferredChannel }
          : {}),
      });
      return { ok: true as const, info: info() };
    }

    return { ok: false as const, reason: "invalid_request" };
  });

  ipc.handle("praxia:link-disconnect", async () => {
    const configDir = deps.getConfigDir();
    savePraxiaLinkConfig(configDir, { version: 1, role: "standalone" });
    return { ok: true as const, info: info() };
  });

  ipc.handle("praxia:link-test-connection", async () => {
    const configDir = deps.getConfigDir();
    const config = loadPraxiaLinkConfig(configDir);
    if (!isClientMode(config)) return { ok: false as const, reason: "unavailable" };
    if (!deps.isUnlocked()) return { ok: false as const, reason: "locked" };
    try {
      await pingClientHost(config);
      return { ok: true as const };
    } catch (err) {
      return { ok: false as const, reason: err instanceof Error ? err.message : "network" };
    }
  });

  ipc.handle("praxia:link-host-regenerate-invite", async () => {
    const configDir = deps.getConfigDir();
    const config = loadPraxiaLinkConfig(configDir);
    if (config.role !== "host") return { ok: false as const, reason: "unavailable" };
    if (!deps.isUnlocked()) return { ok: false as const, reason: "locked" };
    const inviteToken = randomBytes(32).toString("base64url");
    const inviteCode = deriveInviteCode(inviteToken);
    const inviteTokenHash = hashInviteToken(inviteToken);
    const next: HostPraxiaLinkConfig = {
      ...config,
      inviteCode,
      inviteTokenHash,
      inviteExpiresAt: new Date(Date.now() + DEFAULT_INVITE_TTL_MS).toISOString(),
    };
    savePraxiaLinkConfig(configDir, next);
    syncHostStateFile(configDir, next);
    return { ok: true as const, inviteToken, inviteCode, info: info(next) };
  });

  ipc.handle("praxia:link-host-patch-channels", async (_event, raw: unknown) => {
    const configDir = deps.getConfigDir();
    const config = loadPraxiaLinkConfig(configDir);
    if (config.role !== "host") return { ok: false as const, reason: "unavailable" };
    if (!deps.isUnlocked()) return { ok: false as const, reason: "locked" };
    const body = (raw ?? {}) as { tailscale?: unknown; lan?: unknown; strictApproval?: unknown };
    const next: HostPraxiaLinkConfig = {
      ...config,
      channels: {
        tailscale: typeof body.tailscale === "boolean" ? body.tailscale : config.channels.tailscale,
        lan: typeof body.lan === "boolean" ? body.lan : config.channels.lan,
      },
      strictApproval:
        typeof body.strictApproval === "boolean" ? body.strictApproval : config.strictApproval,
    };
    savePraxiaLinkConfig(configDir, next);
    syncHostStateFile(configDir, next);
    // Réapplique les canaux (start/stop) selon le nouvel état — plus simple que
    // de calculer un diff, et startHostGateways est idempotent côté LAN (relance
    // proprement le serveur HTTPS s'il tournait déjà).
    await stopHostGateways(config);
    let finalConfig = next;
    const gateways = await startHostGateways(next, deps.getBackendPort(), configDir);
    if (gateways.spkiPin) {
      finalConfig = persistHostLanPin(configDir, next, gateways.spkiPin);
    }
    return { ok: true as const, info: info(finalConfig) };
  });
}
