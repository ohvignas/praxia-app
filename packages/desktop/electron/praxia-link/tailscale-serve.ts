import { execFile as defaultExecFile } from "node:child_process";
import type { ExecFileOptions } from "node:child_process";

const TAILSCALE_BIN = "tailscale";

export interface TailscaleStatus {
  installed: boolean;
  online: boolean;
  dnsName?: string;
  tailnetName?: string;
}

export interface TailscaleServeStatus {
  active: boolean;
  port?: number;
  funnelEnabled: boolean;
}

export type AssertFunnelOffResult =
  | { ok: true }
  | { ok: false; reason: string };

export interface TailscaleServeOptions {
  execFile?: typeof defaultExecFile;
}

interface TailscaleStatusJson {
  BackendState?: string;
  Self?: {
    DNSName?: string;
    TailscaleIPs?: string[];
  };
  CurrentTailnet?: {
    Name?: string;
    MagicDNSSuffix?: string;
  };
}

interface ServeStatusJson {
  Web?: Record<
    string,
    {
      Handlers?: Record<string, { Proxy?: string }>;
    }
  >;
  TCP?: Record<string, Record<string, unknown>>;
  AllowFunnel?: Record<string, boolean>;
  Services?: Record<string, unknown>;
}

function resolveExecFile(options?: TailscaleServeOptions): typeof defaultExecFile {
  return options?.execFile ?? defaultExecFile;
}

function isNotInstalledError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as NodeJS.ErrnoException;
  return err.code === "ENOENT" || err.errno === -2;
}

async function runTailscale(
  args: string[],
  options?: TailscaleServeOptions,
): Promise<string> {
  const exec = resolveExecFile(options);
  const execOptions: ExecFileOptions = { encoding: "utf8" };
  return new Promise((resolve, reject) => {
    exec(TAILSCALE_BIN, args, execOptions, (error: Error | null, stdout: string | Buffer) => {
      if (error) reject(error);
      else resolve(typeof stdout === "string" ? stdout : stdout.toString("utf8"));
    });
  });
}

function trimDnsName(dnsName: string | undefined): string | undefined {
  if (!dnsName) return undefined;
  const trimmed = dnsName.trim().replace(/\.$/, "");
  return trimmed || undefined;
}

export function parseTailscaleStatusJson(raw: string): TailscaleStatus {
  const parsed = JSON.parse(raw) as TailscaleStatusJson;
  const self = parsed.Self;
  const tailscaleIps = self?.TailscaleIPs ?? [];
  const online =
    parsed.BackendState === "Running" &&
    tailscaleIps.length > 0;

  const status: TailscaleStatus = {
    installed: true,
    online,
  };
  const dnsName = trimDnsName(self?.DNSName);
  if (dnsName) status.dnsName = dnsName;
  const tailnetName = parsed.CurrentTailnet?.Name?.trim();
  if (tailnetName) status.tailnetName = tailnetName;
  return status;
}

export function parseServeStatus(raw: string): TailscaleServeStatus {
  const trimmed = raw.trim();
  if (!trimmed || /^no serve config/i.test(trimmed)) {
    return { active: false, funnelEnabled: false };
  }

  try {
    const parsed = JSON.parse(trimmed) as ServeStatusJson;
    const funnelEnabled = Object.values(parsed.AllowFunnel ?? {}).some(Boolean);
    const port = extractServePort(parsed);

    const active =
      port !== undefined ||
      funnelEnabled ||
      Object.keys(parsed.Web ?? {}).length > 0 ||
      Object.keys(parsed.TCP ?? {}).length > 0 ||
      Object.keys(parsed.Services ?? {}).length > 0;

    const status: TailscaleServeStatus = { active, funnelEnabled };
    if (port !== undefined) status.port = port;
    return status;
  } catch {
    return { active: !/^no serve config/i.test(trimmed), funnelEnabled: false };
  }
}

function extractServePort(parsed: ServeStatusJson): number | undefined {
  for (const web of Object.values(parsed.Web ?? {})) {
    for (const handler of Object.values(web.Handlers ?? {})) {
      const match = handler.Proxy?.match(/127\.0\.0\.1:(\d+)/);
      if (match?.[1]) return Number.parseInt(match[1], 10);
    }
  }

  for (const tcp of Object.values(parsed.TCP ?? {})) {
    for (const portKey of Object.keys(tcp)) {
      const port = Number.parseInt(portKey, 10);
      if (Number.isFinite(port) && portKey === String(port)) return port;
    }
  }

  return undefined;
}

export async function getTailscaleStatus(
  options?: TailscaleServeOptions,
): Promise<TailscaleStatus> {
  try {
    const stdout = await runTailscale(["status", "--json"], options);
    return parseTailscaleStatusJson(stdout);
  } catch (error) {
    if (isNotInstalledError(error)) {
      return { installed: false, online: false };
    }
    return { installed: true, online: false };
  }
}

export async function enableServe(
  port: number,
  options?: TailscaleServeOptions,
): Promise<void> {
  await runTailscale(["serve", "--bg", "--yes", String(port)], options);
}

export async function disableServe(options?: TailscaleServeOptions): Promise<void> {
  await runTailscale(["serve", "reset"], options);
}

export async function getServeStatus(
  options?: TailscaleServeOptions,
): Promise<TailscaleServeStatus> {
  try {
    const stdout = await runTailscale(["serve", "status", "--json"], options);
    return parseServeStatus(stdout);
  } catch {
    try {
      const stdout = await runTailscale(["serve", "status"], options);
      return parseServeStatus(stdout);
    } catch {
      return { active: false, funnelEnabled: false };
    }
  }
}

export async function assertFunnelOff(
  options?: TailscaleServeOptions,
): Promise<AssertFunnelOffResult> {
  const status = await getServeStatus(options);
  if (status.funnelEnabled) {
    return {
      ok: false,
      reason: "Tailscale Funnel is enabled; public exposure must be disabled for Praxia Link",
    };
  }
  return { ok: true };
}
