import { tool } from "ai";
import { z } from "zod";
import type { PraxiaSource } from "../../openai/system-persona.js";

/**
 * Dépendances injectées de l'outil `recherche_approfondie` (testables sans I/O).
 * - caseId : dossier ouvert (portée du chat). Absent → l'outil refuse poliment.
 * - run    : exécute la boucle locale `runDeepResearch` (docs RAG + pack juridique).
 *   Injecté pour les tests ; en prod, assemblé par `liveDeepResearchTool` avec les
 *   vrais services (ctx.llm, évidence documentaire, ctx.legalKnowledge).
 */
export interface DeepResearchToolDeps {
  caseId: string | undefined;
  /** `signal` : « Arrêter » ; la boucle s'arrête au prochain point d'attente et l'appel du modèle est coupé. */
  run: (input: { question: string; signal?: AbortSignal }) => Promise<{ sources: PraxiaSource[] }>;
}

/**
 * Outil AI SDK de recherche approfondie LOCALE. Aucun egress : la boucle interroge
 * uniquement les pièces du dossier (RAG) et le pack juridique embarqué.
 * Sans dossier ouvert → `{ ok: false, message }` SANS lancer la recherche.
 */
export function buildDeepResearchTool(deps: DeepResearchToolDeps) {
  return tool({
    description:
      "Recherche approfondie LOCALE (pièces du dossier + pack juridique), multi-étapes, avec sources. N'utilise pas Internet.",
    inputSchema: z.object({ question: z.string() }),
    execute: async ({ question }, options?: { abortSignal?: AbortSignal }) => {
      const abortSignal = options?.abortSignal;
      if (!deps.caseId) {
        return {
          ok: false as const,
          message: "Ouvrez un dossier pour lancer une recherche approfondie.",
        };
      }
      const { sources } = await deps.run({ question, ...(abortSignal ? { signal: abortSignal } : {}) });
      return { ok: true as const, sources };
    },
  });
}
