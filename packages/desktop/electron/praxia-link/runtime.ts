import { existsSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";

import { computeSpkiPin } from "./cert-pin.js";
import { loadOrCreateLanCert, startLanGateway, stopLanGateway, type LanGatewayHandle } from "./lan-gateway.js";
import {
  loadPraxiaLinkConfig,
  savePraxiaLinkConfig,
  type ClientPraxiaLinkConfig,
  type HostPraxiaLinkConfig,
  type PraxiaLinkConfig,
} from "./config.js";
import { disableServe, enableServe } from "./tailscale-serve.js";

export const LINK_HOST_STATE_FILENAME = "link-host-state.json";

export interface HostLinkStateFile {
  enabled: boolean;
  deviceName: string;
  channels: { tailscale: boolean; lan: boolean };
  strictApproval: boolean;
  invite: {
    code: string;
    expiresAt: string;
    tokenHash: string;
  };
  lanUrl?: string;
  lan?: {
    certFingerprint?: string;
  };
}

export class LinkHostUnreachableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LinkHostUnreachableError";
  }
}

let lanGatewayHandle: LanGatewayHandle | null = null;

export function linkHostStatePath(userDataDir: string): string {
  return join(userDataDir, LINK_HOST_STATE_FILENAME);
}

export function loadLinkConfig(userDataDir: string): PraxiaLinkConfig {
  return loadPraxiaLinkConfig(userDataDir);
}

export function isClientMode(config: PraxiaLinkConfig): config is ClientPraxiaLinkConfig {
  return config.role === "client";
}

export function isHostMode(config: PraxiaLinkConfig): config is HostPraxiaLinkConfig {
  return config.role === "host" && config.enabled;
}

export function resolveClientHostUrl(config: ClientPraxiaLinkConfig): string {
  const { preferredChannel, hostUrls } = config;
  if (preferredChannel === "tailscale" && hostUrls.tailscale) {
    return normalizeBaseUrl(hostUrls.tailscale);
  }
  if (preferredChannel === "lan" && hostUrls.lan) {
    return normalizeBaseUrl(hostUrls.lan);
  }
  if (hostUrls.tailscale) return normalizeBaseUrl(hostUrls.tailscale);
  if (hostUrls.lan) return normalizeBaseUrl(hostUrls.lan);
  throw new LinkHostUnreachableError("Aucune URL hôte configurée");
}

export interface NetworkInterfaceEntry {
  address: string;
  family: string | number;
  internal: boolean;
}

export interface NetworkInterfacesModule {
  networkInterfaces(): NodeJS.Dict<NetworkInterfaceEntry[]> | undefined;
}

function isNonInternalIPv4(entry: NetworkInterfaceEntry): boolean {
  const family = entry.family;
  const isIPv4 = family === "IPv4" || family === 4;
  return isIPv4 && !entry.internal;
}

function pickFirstNonInternalIPv4(entries: NetworkInterfaceEntry[] | undefined): string | null {
  if (!entries) return null;
  for (const entry of entries) {
    if (isNonInternalIPv4(entry)) return entry.address;
  }
  return null;
}

/** First non-internal IPv4, preferring en0 (typical Mac WiFi/Ethernet). */
export function detectLanBindAddress(
  osModule: NetworkInterfacesModule = os,
): string | null {
  const interfaces = osModule.networkInterfaces();
  if (!interfaces) return null;

  const en0 = pickFirstNonInternalIPv4(interfaces.en0);
  if (en0) return en0;

  for (const name of Object.keys(interfaces)) {
    if (name === "en0") continue;
    const ip = pickFirstNonInternalIPv4(interfaces[name]);
    if (ip) return ip;
  }

  return null;
}

export function resolveLinkConnectOrigins(config: PraxiaLinkConfig): string[] {
  if (config.role !== "client") return [];
  const origins = new Set<string>();
  for (const raw of [config.hostUrls.tailscale, config.hostUrls.lan]) {
    if (!raw) continue;
    try {
      origins.add(new URL(raw).origin);
    } catch {
      // ignore malformed persisted URLs
    }
  }
  return [...origins];
}

export function syncHostStateFile(userDataDir: string, config: PraxiaLinkConfig): void {
  const path = linkHostStatePath(userDataDir);
  if (config.role !== "host") return;

  let lanUrl: string | undefined;
  if (config.channels.lan && config.lan?.bindAddress && config.lan?.port) {
    lanUrl = `https://${config.lan.bindAddress}:${config.lan.port}`;
  }

  const state: HostLinkStateFile = {
    enabled: config.enabled,
    deviceName: config.deviceName,
    channels: config.channels,
    strictApproval: config.strictApproval,
    invite: {
      code: config.inviteCode,
      expiresAt: config.inviteExpiresAt,
      tokenHash: config.inviteTokenHash,
    },
    ...(lanUrl ? { lanUrl } : {}),
    ...(config.lan?.certFingerprint
      ? { lan: { certFingerprint: config.lan.certFingerprint } }
      : {}),
  };

  writeFileSync(path, JSON.stringify(state, null, 2), { mode: 0o600 });
}

export function shouldPinHostCertificate(
  hostname: string,
  config: ClientPraxiaLinkConfig,
): boolean {
  if (!config.hostUrls.lan) return false;
  try {
    return new URL(config.hostUrls.lan).hostname === hostname;
  } catch {
    return false;
  }
}

export function verifyLanCertificatePin(certificateData: string, expectedPin: string): boolean {
  try {
    return computeSpkiPin(certificateData) === expectedPin;
  } catch {
    return false;
  }
}

function resolveLinkNetFetch(): typeof globalThis.fetch {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { net } = require("electron") as { net?: { fetch?: typeof globalThis.fetch } };
    if (typeof net?.fetch === "function") {
      return net.fetch.bind(net);
    }
  } catch {
    // Vitest / non-Electron contexts fall back to global fetch.
  }
  return globalThis.fetch;
}

const linkNetFetch = resolveLinkNetFetch();

export async function startClientSession(options: {
  config: ClientPraxiaLinkConfig;
  fetch?: typeof globalThis.fetch;
  requireTouchId?: () => Promise<void>;
}): Promise<{ ready: true }> {
  const fetchFn = options.fetch ?? linkNetFetch;
  if (options.requireTouchId) {
    await options.requireTouchId();
  }

  const hostUrl = resolveClientHostUrl(options.config);
  const response = await fetchFn(`${hostUrl}/v1/link/ping`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${options.config.deviceToken}`,
    },
  });

  if (!response.ok) {
    throw new LinkHostUnreachableError(
      response.status === 401
        ? "Accès refusé — poste révoqué ou token invalide"
        : `Impossible de joindre l'hôte du cabinet (HTTP ${response.status})`,
    );
  }

  const body = (await response.json()) as { ok?: boolean };
  if (body.ok !== true) {
    throw new LinkHostUnreachableError("Réponse hôte invalide");
  }

  return { ready: true };
}

export async function pingClientHost(
  config: ClientPraxiaLinkConfig,
  fetchFn: typeof globalThis.fetch = linkNetFetch,
): Promise<{ ok: true }> {
  const hostUrl = resolveClientHostUrl(config);
  const response = await fetchFn(`${hostUrl}/v1/link/ping`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${config.deviceToken}`,
    },
  });
  if (!response.ok) {
    throw new LinkHostUnreachableError(`Ping hôte échoué (HTTP ${response.status})`);
  }
  const body = (await response.json()) as { ok?: boolean };
  if (body.ok !== true) {
    throw new LinkHostUnreachableError("Réponse hôte invalide");
  }
  return { ok: true };
}

export async function startHostGateways(
  config: HostPraxiaLinkConfig,
  backendPort: number,
  userDataDir: string,
): Promise<{ tailscaleStarted: boolean; lanStarted: boolean; spkiPin?: string }> {
  if (!config.enabled) {
    return { tailscaleStarted: false, lanStarted: false };
  }

  let tailscaleStarted = false;
  let lanStarted = false;
  let spkiPin: string | undefined;

  if (config.channels.tailscale) {
    try {
      await enableServe(backendPort);
      tailscaleStarted = true;
    } catch (err) {
      process.stderr.write(
        `[praxia-link] tailscale serve: ${err instanceof Error ? err.message : String(err)}\n`,
      );
    }
  }

  if (config.channels.lan) {
    if (!config.lan?.bindAddress) {
      process.stderr.write("[praxia-link] lan gateway skipped: no bindAddress configured\n");
    } else {
      try {
        if (lanGatewayHandle) {
          await stopLanGateway(lanGatewayHandle.server);
          lanGatewayHandle = null;
        }
        const bindAddress = config.lan.bindAddress;
        const port = config.lan.port ?? 8443;
        const lanCert = loadOrCreateLanCert(userDataDir);
        lanGatewayHandle = await startLanGateway({
          bindAddress,
          port,
          backendPort,
          certPem: lanCert.certPem,
          keyPem: lanCert.keyPem,
        });
        lanStarted = true;
        spkiPin = lanCert.spkiPin;
      } catch (err) {
        process.stderr.write(
          `[praxia-link] lan gateway: ${err instanceof Error ? err.message : String(err)}\n`,
        );
      }
    }
  }

  return {
    tailscaleStarted,
    lanStarted,
    ...(spkiPin !== undefined ? { spkiPin } : {}),
  };
}

export async function stopHostGateways(config: PraxiaLinkConfig): Promise<void> {
  if (config.role === "host" && config.channels.tailscale) {
    try {
      await disableServe();
    } catch {
      // best-effort shutdown
    }
  }
  if (lanGatewayHandle) {
    try {
      await stopLanGateway(lanGatewayHandle.server);
    } catch {
      // best-effort shutdown
    }
    lanGatewayHandle = null;
  }
}

export function persistHostLanPin(
  userDataDir: string,
  config: HostPraxiaLinkConfig,
  spkiPin: string,
): HostPraxiaLinkConfig {
  const next: HostPraxiaLinkConfig = {
    ...config,
    lan: {
      ...config.lan,
      certFingerprint: spkiPin,
    },
  };
  savePraxiaLinkConfig(userDataDir, next);
  syncHostStateFile(userDataDir, next);
  return next;
}

export function hostStateFileExists(userDataDir: string): boolean {
  return existsSync(linkHostStatePath(userDataDir));
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}
