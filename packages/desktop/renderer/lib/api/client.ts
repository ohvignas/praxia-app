// SECURITY NOTE:
//
// VITE_API_BEARER is inlined into the bundled JavaScript at build time. Treat
// this as a development-only convenience for the Praxia "demo" bridge token —
// NEVER set it to a real production secret. The desktop Electron app should
// inject a runtime token via window.praxiaBridge.* IPC instead. This file's
// fetch wrapper exists to support pnpm dev against the Express dev-server.

export const BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
  "http://localhost:3001";

// "demo" mirrors PRAXIA_BRIDGE_TOKEN + PRAXIA_ALLOW_DEMO_AUTH=true from packages/server/src/dev-server.ts
export const DEV_BEARER =
  (import.meta.env.VITE_API_BEARER as string | undefined)?.trim() || "demo";

export interface BridgeAuth {
  readonly baseUrl: string;
  readonly token: string;
}

interface PraxiaBridgeWindow {
  praxia?: { getBridgeConfig?: () => Promise<{ baseUrl: string; token: string }> };
}

let cachedBridge: BridgeAuth | null = null;

/**
 * Resolve the backend base URL + bearer token.
 *
 * In the Electron renderer, `window.praxia.getBridgeConfig()` returns the real
 * per-session backend address and `PRAXIA_BRIDGE_TOKEN` — the ONLY credential
 * the packaged backend accepts. The build-time `DEV_BEARER` ("demo") is rejected
 * unless `PRAXIA_ALLOW_DEMO_AUTH=true`, which only the pnpm-dev Express server
 * sets. So we prefer the IPC bridge config when present and fall back to the
 * build-time values for `pnpm dev` and unit tests. The session token is stable
 * for the app lifetime, so the first successful lookup is cached.
 */
export async function resolveBridge(): Promise<BridgeAuth> {
  const praxia = (globalThis as unknown as PraxiaBridgeWindow).praxia;
  if (praxia?.getBridgeConfig) {
    if (cachedBridge) return cachedBridge;
    const cfg = await praxia.getBridgeConfig();
    cachedBridge = { baseUrl: cfg.baseUrl, token: cfg.token };
    return cachedBridge;
  }
  return { baseUrl: BASE_URL, token: DEV_BEARER };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Message lisible renvoyé par le serveur (corps `{ error: { message } }`), quand il existe. */
    public serverMessage?: string,
    /** Délai d'attente annoncé par le serveur (`Retry-After`, en secondes), quand il existe. */
    public retryAfterSeconds?: number,
    /** Type d'erreur renvoyé par le serveur (corps `{ error: { type } }`), quand il existe. */
    public serverType?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** `Retry-After` en secondes (forme numérique seulement ; une date HTTP est ignorée). */
function retryAfterOf(res: Response): number | undefined {
  const raw = res.headers?.get?.("Retry-After");
  if (!raw) return undefined;
  const seconds = Number(raw.trim());
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : undefined;
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const { baseUrl, token } = await resolveBridge();
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    // Le message du serveur explique un refus ou une panne : il doit arriver jusqu'à l'écran (comme `apiFetchBlob`).
    const served = await serverErrorOf(res);
    throw new ApiError(res.status, `${res.status} ${res.statusText} for ${path}`, served.text, retryAfterOf(res), served.type);
  }
  return res.json() as Promise<T>;
}

/** Phrase (`text`) et type de l'erreur renvoyés par le serveur ; la phrase est filtrée en aval (`messageUtilisateur`). */
async function serverErrorOf(res: Response): Promise<{ text?: string; type?: string }> {
  try {
    const body = (await res.json()) as { error?: { message?: unknown; type?: unknown } };
    const text = body.error?.message;
    const type = body.error?.type;
    return {
      ...(typeof text === "string" && text !== "" ? { text } : {}),
      ...(typeof type === "string" && type !== "" ? { type } : {}),
    };
  } catch {
    return {};
  }
}

/** Nom de fichier annoncé par `Content-Disposition` (`filename*=UTF-8''…` ou `filename="…"`). */
function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      /* repli sur filename= */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() || null;
}

/**
 * Variante binaire d'`apiFetch` (même adresse et même jeton) : renvoie le fichier et son
 * nom, pour les téléchargements (export Word).
 */
export async function apiFetchBlob(
  path: string,
  init?: RequestInit,
): Promise<{ blob: Blob; filename: string | null }> {
  const { baseUrl, token } = await resolveBridge();
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    throw new ApiError(res.status, `${res.status} ${res.statusText} for ${path}`, (await serverErrorOf(res)).text);
  }
  return { blob: await res.blob(), filename: filenameFromDisposition(res.headers.get("Content-Disposition")) };
}
