// Custom `app://` scheme that serves the packaged renderer instead of `file://`.
// Electron security checklist item 18: avoid `file://` (extra privileges).
// `registerAppSchemeAsPrivileged` MUST run before `app.ready`.

import { promises as fsPromises } from "node:fs";
import * as path from "node:path";

export const APP_SCHEME = "app";
export const APP_HOST = "praxia";
export const APP_INDEX_URL = `${APP_SCHEME}://${APP_HOST}/index.html`;

const ALLOWED_EXTENSIONS = new Set([
  ".avif",
  ".css",
  ".gif",
  ".html",
  ".ico",
  ".jpeg",
  ".jpg",
  ".js",
  ".json",
  ".map",
  ".mjs",
  ".onnx",
  ".otf",
  ".png",
  ".svg",
  ".ttf",
  ".txt",
  ".wasm",
  ".webmanifest",
  ".webp",
  ".woff",
  ".woff2",
]);

const MIME_TYPES: Record<string, string> = {
  ".avif": "image/avif",
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".onnx": "application/octet-stream",
  ".otf": "font/otf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export interface PrivilegedSchemeRegistrar {
  registerSchemesAsPrivileged(
    customSchemes: Array<{
      scheme: string;
      privileges: {
        standard?: boolean;
        secure?: boolean;
        supportFetchAPI?: boolean;
        corsEnabled?: boolean;
      };
    }>,
  ): void;
}

export interface ProtocolHandleRegistrar {
  handle(scheme: string, handler: (request: Request) => Response | Promise<Response>): void;
}

/**
 * Map an `app://praxia/…` request to a file under `bundleRoot`.
 * Returns `null` for any other host, traversal (`..`), absolute/drive path,
 * or extension outside the allowlist.
 */
export function resolveAppProtocolFilePath(requestUrl: string, bundleRoot: string): string | null {
  // Refuse traversal before the URL parser can normalize `..` / `%2e%2e` away.
  if (requestUrl.includes("..") || /%2e/i.test(requestUrl)) return null;

  let parsed: URL;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${APP_SCHEME}:`) return null;
  if (parsed.hostname !== APP_HOST) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("..") || decoded.includes("\\")) {
    return null;
  }

  const relative = decoded.replace(/^\/+/, "");
  if (relative.includes("..") || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(relative)) {
    return null;
  }
  if (path.win32.isAbsolute(relative) || /^[a-zA-Z]:/.test(relative)) {
    return null;
  }

  const normalizedRel = path.posix.normalize(relative);
  if (normalizedRel.startsWith("..") || path.posix.isAbsolute(normalizedRel)) {
    return null;
  }

  const fileRel = normalizedRel === "" || normalizedRel === "." ? "index.html" : normalizedRel;
  const ext = path.posix.extname(fileRel).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) return null;

  const root = path.resolve(bundleRoot);
  const resolved = path.resolve(root, fileRel);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  return resolved;
}

export function registerAppSchemeAsPrivileged(protocolApi: PrivilegedSchemeRegistrar): void {
  protocolApi.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
      },
    },
  ]);
}

/**
 * Sert le bundle renderer. La `Response` est construite ici (lecture directe via
 * `fs.promises.readFile`, MIME explicite) : une réponse `net.fetch(file://)` n'est
 * pas filtrée par `onHeadersReceived`, donc la CSP doit être posée sur la Response.
 * `getCsp` est évalué à chaque requête (la CSP dépend de la config Praxia Link).
 */
export function registerAppProtocolHandler(
  protocolApi: ProtocolHandleRegistrar,
  bundleRoot: string,
  getCsp: () => string,
): void {
  protocolApi.handle(APP_SCHEME, async (request) => {
    const notFound = () =>
      new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
    const filePath = resolveAppProtocolFilePath(request.url, bundleRoot);
    if (!filePath) return notFound();
    let body: Buffer;
    try {
      body = await fsPromises.readFile(filePath);
    } catch {
      return notFound();
    }
    const ext = path.extname(filePath).toLowerCase();
    return new Response(new Uint8Array(body), {
      status: 200,
      headers: {
        "content-type": MIME_TYPES[ext] ?? "application/octet-stream",
        "content-security-policy": getCsp(),
      },
    });
  });
}
