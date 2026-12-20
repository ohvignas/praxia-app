import { timingSafeEqual } from "node:crypto";

import { loadMcpExternalAccess } from "./external-access-store.js";

interface McpExternalAccessFile {
  version: 1;
  sseEnabled: boolean;
  token: string | null;
}

function loadFromPath(configPath: string): McpExternalAccessFile | null {
  try {
    const file = loadMcpExternalAccess(configPath);
    return file;
  } catch {
    return null;
  }
}

export function validateMcpExternalBearer(
  configPath: string | undefined,
  authorizationHeader: string | undefined,
): boolean {
  if (!configPath) return false;
  const file = loadFromPath(configPath);
  if (!file?.sseEnabled || !file.token) return false;
  const match = authorizationHeader?.match(/^Bearer\s+(.+)$/i);
  const candidate = match?.[1]?.trim();
  if (!candidate) return false;
  const expected = Buffer.from(file.token);
  const actual = Buffer.from(candidate);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function isLocalhostRequest(remoteAddress: string | undefined): boolean {
  if (!remoteAddress) return false;
  return remoteAddress === "127.0.0.1" || remoteAddress === "::1" || remoteAddress === "::ffff:127.0.0.1";
}
