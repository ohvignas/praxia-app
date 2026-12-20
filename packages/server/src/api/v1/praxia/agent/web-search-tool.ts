import { tool } from "ai";
import { z } from "zod";
import { assertNoPii, type SearchHit } from "@praxia/web-search";
import { throwIfStopped } from "./tool-abort";

/**
 * Dépendances injectées de l'outil `rechercher_web` (testables sans réseau).
 * SÉCURITÉ : la requête brute (potentiellement chargée en PII) ne doit JAMAIS
 * atteindre `search` — seule la sortie de `sanitize`, vérifiée par `assertNoPii`,
 * part vers le moteur (DuckDuckGo comme Perplexity).
 */
export interface WebSearchToolDeps {
  engine: "DuckDuckGo" | "Perplexity";
  sanitize: (query: string) => Promise<{ sanitized: string; reformulated: boolean; piiCount: number }>;
  /** `signal` : « Arrêter » ; la recherche rend la main dès l'arrêt. */
  search: (query: string, signal?: AbortSignal) => Promise<readonly SearchHit[]>;
}

/**
 * Outil AI SDK de recherche web avec garde PII.
 * Flux : `sanitize(query)` → `assertNoPii(sanitized)` → `search(sanitized)`.
 * Le moteur est choisi en amont (DuckDuckGo gratuit par défaut, Perplexity si le
 * cabinet a posé sa clé). Une panne du moteur ne casse pas le flux : on renvoie
 * `{ configured: false, message }` au lieu de lever (le stream reste vivant).
 */
/** Plafond de longueur de la requête web : une question de recherche, pas un extrait de pièce. */
export const WEB_SEARCH_QUERY_MAX_LENGTH = 200;

export function buildWebSearchTool(deps: WebSearchToolDeps) {
  return tool({
    // Texte honnête (audit H3 2026-11) : le masquage est fait par motifs (e-mails, téléphones,
    // IBAN, numéros d'identification). Les noms de personnes et de sociétés ne sont PAS détectés.
    description:
      "Recherche sur le web (moteur externe). Avant l'envoi, les e-mails, numéros de téléphone, IBAN " +
      "et numéros d'identification détectés sont masqués ; les noms de personnes et de sociétés ne sont " +
      "PAS détectés et partiraient tels quels : n'y mets jamais de nom de client, de partie ni de détail " +
      "d'une affaire. À utiliser pour des informations publiques (jurisprudence, doctrine, actualité juridique), " +
      `en une requête courte (${WEB_SEARCH_QUERY_MAX_LENGTH} caractères maximum).`,
    inputSchema: z.object({
      query: z.string().min(1).max(WEB_SEARCH_QUERY_MAX_LENGTH).describe("Sujet de recherche, sans nom ni détail d'affaire"),
    }),
    execute: async ({ query }, options?: { abortSignal?: AbortSignal }) => {
      const abortSignal = options?.abortSignal;
      // Garde côté exécution aussi (le schéma seul ne protège pas un appel direct).
      if (query.length > WEB_SEARCH_QUERY_MAX_LENGTH) {
        return {
          configured: false as const,
          engine: deps.engine,
          message: `Requête trop longue (${WEB_SEARCH_QUERY_MAX_LENGTH} caractères maximum) : reformulez une question de recherche courte.`,
        };
      }
      const s = await deps.sanitize(query);
      assertNoPii(s.sanitized); // lève WebSearchBlockedError si PII résiduelle
      throwIfStopped(abortSignal);
      try {
        const hits = await (abortSignal ? deps.search(s.sanitized, abortSignal) : deps.search(s.sanitized));
        return {
          configured: true as const,
          engine: deps.engine,
          sanitizedQuery: s.sanitized,
          piiRemoved: s.piiCount,
          hits,
        };
      } catch (err) {
        // « Arrêter » n'est pas une panne du moteur : l'arrêt remonte tel quel.
        if (abortSignal?.aborted) throw err;
        // Jamais d'erreur avalée en silence : on logue pour le diagnostic, et on
        // distingue la panne PERMANENTE (clé Perplexity invalide → HTTP 401) de la
        // panne transitoire, pour ne pas mentir à l'avocat.
        console.warn("[agent] rechercher_web failed:", err);
        const invalidKey = err instanceof Error && err.message.includes("HTTP 401");
        return {
          configured: false as const,
          engine: deps.engine,
          message: invalidKey
            ? "Clé Perplexity invalide — vérifiez Réglages › Recherche web."
            : "Le moteur de recherche est momentanément indisponible.",
        };
      }
    },
  });
}
