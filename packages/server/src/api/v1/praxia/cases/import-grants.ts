import { randomBytes, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";

interface ImportGrantEntry {
  paths: Set<string>;
  expiresAt: number;
}

export interface ImportGrantStore {
  issue(paths: string[]): string;
  consume(token: string, requestedPaths: string[]): boolean;
}

export function createImportGrantStore(options: { now?: () => number; ttlMs?: number } = {}): ImportGrantStore {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? 5 * 60_000;
  const grants = new Map<string, ImportGrantEntry>();

  return {
    issue(paths: string[]): string {
      const token = randomBytes(24).toString("base64url");
      grants.set(token, {
        paths: new Set(paths.map(normalizePath)),
        expiresAt: now() + ttlMs,
      });
      return token;
    },

    consume(token: string, requestedPaths: string[]): boolean {
      const grant = grants.get(token);
      if (!grant || grant.expiresAt < now()) {
        grants.delete(token);
        return false;
      }

      const requested = requestedPaths.map(normalizePath);
      const authorized = requested.every((sourcePath) => grant.paths.has(sourcePath));
      if (!authorized) return false;

      grants.delete(token);
      return true;
    },
  };
}

export function isImportGrantIssuerAuthorized(expectedToken: string | undefined, candidateToken: string | null): boolean {
  if (!expectedToken || expectedToken.length < 32 || !candidateToken) return false;
  const expected = Buffer.from(expectedToken);
  const actual = Buffer.from(candidateToken);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function normalizePath(sourcePath: string): string {
  return resolve(sourcePath);
}
