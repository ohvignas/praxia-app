/** CORS allowlist for the local Express backend (dev:full + packaged Electron). */

export const DEFAULT_ALLOWED_ORIGINS = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "file://",
  // Renderer packagé C-32 : Chromium envoie Origin: app://praxia (APP_SCHEME/APP_HOST).
  "app://praxia",
]);

export function isAllowedCorsOrigin(
  origin: string | undefined,
  allowed: ReadonlySet<string> = DEFAULT_ALLOWED_ORIGINS,
): boolean {
  if (!origin) return true;
  // Hors dev/test : l'app packagée envoie `app://praxia`. `null` (iframe sandboxée,
  // redirect cross-origin, file://) n'est plus de confiance en production.
  const strict = process.env.PRAXIA_STRICT_CORS === "1" || process.env.NODE_ENV === "production";
  if (strict && (origin === "null" || origin === "file://")) {
    return false;
  }
  return origin === "null" || allowed.has(origin);
}
