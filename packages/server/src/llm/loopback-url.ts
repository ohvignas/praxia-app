// « Local » se vérifie : hôte de boucle locale lu sur l'URL ANALYSÉE (new URL), jamais par comparaison de chaînes.
// Accepté : http/https, sans identifiants, hôte `localhost` exact, une IPv4 127.0.0.0/8 (formes normalisées par
// l'analyseur WHATWG comprises), ou [::1]. Refusé : tout le reste (`127.0.0.1.evil.com`, `localhost.evil.com`,
// `localhost.` à point final, `[::ffff:127.0.0.1]`, `0.0.0.0`, autres schémas). Les sockets unix ne passent pas par
// `fetch` : elles ne sont pas acceptées.
import { isIPv4 } from "node:net";

export function isLoopbackUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host === "[::1]") return true;
  return isIPv4(host) && host.split(".")[0] === "127";
}

/** App empaquetée (le desktop pose PRAXIA_STRICT_CORS=1) ou build de production. */
export function isProductionEnv(env: NodeJS.ProcessEnv): boolean {
  return env.PRAXIA_STRICT_CORS === "1" || env.NODE_ENV === "production";
}

export const DEFAULT_OLLAMA_BASE_URL = "http://127.0.0.1:11434";

/**
 * Adresse de l'Ollama local (embeddings, HyDE, client 100 % local). Hors boucle locale : refus en production ;
 * en dev, gardée avec un avertissement (le conteneur dev-app joint Ollama par le nom « ollama »).
 */
export function localOllamaBaseUrl(env: NodeJS.ProcessEnv): string {
  const url = env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL;
  if (isLoopbackUrl(url)) return url;
  if (isProductionEnv(env)) {
    throw new Error("OLLAMA_BASE_URL hors boucle locale refusée : l'Ollama local doit écouter sur 127.0.0.1, ::1 ou localhost");
  }
  console.warn("[praxia] OLLAMA_BASE_URL hors boucle locale (dev uniquement) : les requêtes locales quittent ce poste");
  return url;
}
