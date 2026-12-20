// Whitelist par défaut Praxia V1 — §14.5 du design doc.
//
// Aucun wildcard implicite : `api.bubble.io` ≠ `bubble.io` ≠ `*.bubble.io`.
// Si on veut autoriser un sous-domaine, on l'ajoute explicitement.

/**
 * Hôte du serveur juridique `praxia-legal-api` (seul hôte autorisé pour la recherche juridique distante). Domaine à
 * nous, indépendant de l'hébergeur. L'ancien hôte chez l'hébergeur précédent (un nom en `*.fly.dev`) a été RETIRÉ et ne doit pas revenir :
 * un nom laissé ici est une sortie autorisée vers un hôte que quelqu'un d'autre pourrait un jour servir.
 */
export const LEGAL_API_HOST = "legal-api.praxia.illith.com";

export const DEFAULT_WHITELIST: readonly string[] = [
  // Bubble — SaaS cloud governance (anonymisé)
  "api.bubble.io",
  // Recherche web sécurisée
  "api.perplexity.ai",
  // Recherche web gratuite (DuckDuckGo HTML, sans clé)
  "html.duckduckgo.com",
  // Sources juridiques FR
  "legifrance.gouv.fr",
  "www.legifrance.gouv.fr",
  "eur-lex.europa.eu",
  "hudoc.echr.coe.int",
  "juricaf.org",
  // Sources juridiques QC
  "canlii.org",
  "soquij.qc.ca",
  // Signature électronique
  "api.documenso.com",
  // Téléchargement modèles LLM (auth/registry)
  "registry.ollama.ai",
  // Hugging Face — téléchargement modèles ML (GLiNER, embeddings)
  "huggingface.co",
  // Bibliothèque juridique serveur (plan 6ter) — questions pseudonymisées seulement.
  LEGAL_API_HOST,
] as const;

/**
 * Renvoie `true` si `host` figure dans la whitelist (match exact, case-insensitive).
 *
 * NB : `host` doit être le hostname pur (sans port, sans path). Voir
 * `extractHost()` pour normaliser.
 */
export function isHostWhitelisted(host: string, whitelist: readonly string[]): boolean {
  const lower = host.toLowerCase();
  return whitelist.some((w) => w.toLowerCase() === lower);
}

/**
 * Adresses loopback IPv4/IPv6 — jamais soumises au firewall (sauf si désactivé).
 */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);

export function isLoopback(host: string): boolean {
  const lower = host.toLowerCase();
  return LOOPBACK_HOSTS.has(lower) || lower.startsWith("127.");
}

/**
 * Extrait le hostname (lower-case) depuis une URL ou un host[:port].
 * Renvoie `null` si parse impossible.
 */
export function extractHost(urlOrHost: string): string | null {
  // Forme URL complète
  if (urlOrHost.includes("://")) {
    try {
      return new URL(urlOrHost).hostname.toLowerCase();
    } catch {
      return null;
    }
  }
  // Forme host:port
  const colonIdx = urlOrHost.indexOf(":");
  if (colonIdx >= 0) {
    return urlOrHost.slice(0, colonIdx).toLowerCase();
  }
  return urlOrHost.toLowerCase();
}
