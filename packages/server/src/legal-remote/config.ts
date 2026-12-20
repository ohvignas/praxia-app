import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { LegalApiEndpointConfigSchema } from "@praxia/legal-api-contract";
import { LEGAL_API_HOST, isLoopback } from "@praxia/outbound-firewall";
import { createIpcTokenSource, processTokenChannel } from "./ipc-token-source";

/** Adresse par défaut du serveur juridique (surchargée par `PRAXIA_LEGAL_API_URL`). */
export const DEFAULT_LEGAL_API_URL = "https://legal-api.praxia.illith.com";

/** Fichier du jeton par défaut (surchargé par `PRAXIA_LEGAL_API_TOKEN_FILE`). */
export function defaultLegalApiTokenFile(home: string = homedir()): string {
  return join(home, ".praxia", "legal-api-token");
}

/**
 * Source du jeton `legal-api`. Le jeton n'est JAMAIS journalisé ni renvoyé dans une
 * erreur : seul `get()` le rend, à l'appelant HTTP qui le place dans l'en-tête.
 */
export interface TokenSource {
  get(): Promise<string | null>;
  invalidate(): void;
  /** Motif connu de l'absence de jeton (source IPC seulement) ; absent ou `null` : aucun motif. */
  refusal?(): string | null;
  /**
   * La recherche distante vaut-elle d'être proposée ? Lecture d'état seulement : ne demande JAMAIS de jeton (le
   * portail n'est appelé qu'à une vraie recherche). Absent : l'appelant se rabat sur `get()`.
   */
  ready?(): boolean;
}

/**
 * Jeton lu depuis l'environnement (`PRAXIA_LEGAL_API_TOKEN`) sinon depuis un fichier,
 * relu au plus toutes les `cacheMs` (rotation du fichier prise en compte).
 */
export function createFileTokenSource(o: {
  env?: NodeJS.ProcessEnv;
  file?: string;
  cacheMs?: number;
  now?: () => number;
  readFile?: (path: string) => string;
}): TokenSource {
  const env = o.env ?? process.env;
  const file = o.file ?? env.PRAXIA_LEGAL_API_TOKEN_FILE ?? defaultLegalApiTokenFile();
  const cacheMs = o.cacheMs ?? 60_000;
  const now = o.now ?? Date.now;
  const read = o.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  let cached: { value: string | null; at: number } | null = null;
  const load = (): string | null => {
    const fromEnv = env.PRAXIA_LEGAL_API_TOKEN?.trim();
    if (fromEnv) return fromEnv;
    try {
      const v = read(file).trim();
      return v.length > 0 ? v : null;
    } catch {
      return null; // fichier absent ou illisible : pas de jeton (jamais de détail journalisé)
    }
  };
  return {
    get() {
      if (!cached || now() - cached.at >= cacheMs) cached = { value: load(), at: now() };
      return Promise.resolve(cached.value);
    },
    invalidate() {
      cached = null;
    },
  };
}

export interface LegalApiConfig {
  baseUrl: string;
  host: string;
  token: TokenSource;
}

/**
 * Configuration du client distant. `null` si désactivé (`PRAXIA_LEGAL_API_DISABLED=1`)
 * ou si l'URL est invalide (https obligatoire, http seulement en boucle locale).
 */
export function resolveLegalApiConfig(env: NodeJS.ProcessEnv = process.env, token?: TokenSource): LegalApiConfig | null {
  if (env.PRAXIA_LEGAL_API_DISABLED === "1") return null;
  const raw = (env.PRAXIA_LEGAL_API_URL ?? DEFAULT_LEGAL_API_URL).trim();
  const normalized = normalizeBaseUrl(raw);
  if (!normalized) return null;
  // Le client applique le pare-feu avec le SEUL hôte de cette configuration : c'est donc ici que l'hôte est borné.
  // Hors boucle locale (essais), seul l'hôte du serveur juridique est admis ; toute autre adresse désactive la
  // recherche distante plutôt que d'envoyer la question et le jeton ailleurs (ancien hôte Fly compris).
  const hostname = new URL(normalized).hostname.toLowerCase();
  if (hostname !== LEGAL_API_HOST && !isLoopback(hostname)) return null;
  return { baseUrl: normalized, host: new URL(normalized).hostname, token: token ?? defaultTokenSource(env) };
}

/**
 * `PRAXIA_LEGAL_API_TOKEN_SOURCE=ipc` (posé par l'app construite) : le jeton vient UNIQUEMENT du processus principal,
 * par le canal IPC ; ni la variable d'environnement ni le fichier en clair ne sont lus. Canal absent : aucun jeton.
 * Sans ce réglage (développement) : variable d'environnement, sinon fichier.
 */
function defaultTokenSource(env: NodeJS.ProcessEnv): TokenSource {
  if (env.PRAXIA_LEGAL_API_TOKEN_SOURCE !== "ipc") return createFileTokenSource({ env });
  const channel = processTokenChannel();
  if (channel === null) return { get: () => Promise.resolve(null), invalidate: () => undefined, refusal: () => "portal_unreachable", ready: () => false };
  // Licence présente au lancement du backend (l'app la lui signale) : sans elle, la recherche n'est pas proposée.
  return createIpcTokenSource({ channel, licensed: () => (env.PRAXIA_LICENSE_KEY ?? "").trim().length > 0 });
}

/** Origine seule (sans chemin) validée par le contrat ; `null` si refusée. */
export function normalizeBaseUrl(raw: string): string | null {
  let origin: string;
  try {
    const u = new URL(raw);
    if (u.pathname !== "/" && u.pathname !== "") return null;
    origin = `${u.protocol}//${u.host}/`;
    if (u.username || u.password || u.search || u.hash) return null;
  } catch {
    return null;
  }
  const parsed = LegalApiEndpointConfigSchema.safeParse({ baseUrl: origin });
  return parsed.success ? origin.replace(/\/$/, "") : null;
}
