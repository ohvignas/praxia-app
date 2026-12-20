import type { PraxiaHandlerContext } from "../context.js";
import { localPackAllowed } from "../agent/legal-search-mode.js";
import { onlineLibraryMessage, removedNotice } from "../legal-library/online.js";
import { LEGAL_QUERY_MAX_CHARS, LEGAL_QUERY_TOO_LONG, legalQueryProblem } from "../agent/legal-query.js";
import { normalizeLegalQueryText } from "../../../../legal-remote/prepare-query.js";

export interface RuntimeNode { id: string; kind: string; type: string; data: { label?: string; config?: Record<string, unknown>; disabled?: boolean } }
export interface NodeRunResult { ok: boolean; output?: unknown; error?: string }
export interface NodeRuntimeCtx { praxia: PraxiaHandlerContext; cabinet_id: string; user_id: number }
export interface NodeRuntime {
  run(node: RuntimeNode, inputs: unknown[], ctx?: NodeRuntimeCtx): Promise<NodeRunResult>;
}

function cfg(node: RuntimeNode): Record<string, unknown> { return node.data.config ?? {}; }

/** Coerce une valeur inconnue en string de façon sûre (évite no-base-to-string). */
function str(v: unknown, fallback = ""): string {
  if (v === null || v === undefined) return fallback;
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return fallback;
}

/** Sortie « stub honnête » : exécution réelle branchée plus tard, libellée comme non câblée. */
function honestStub(label: string, detail: string): NodeRunResult {
  return { ok: true, output: { stub: true, note: `${label} non encore branché — ${detail}` } };
}

export const NODE_RUNTIME: Record<string, NodeRuntime> = {
  // Déclencheurs — émettent un payload de départ (en mode test, déclenchement manuel)
  cron: { run: (n) => Promise.resolve({ ok: true, output: { trigger: "cron", at: "test-run", config: cfg(n) } }) },
  email: { run: (n) => Promise.resolve({ ok: true, output: { trigger: "email", config: cfg(n) } }) },
  case_created: { run: (n) => Promise.resolve({ ok: true, output: { trigger: "case_created", config: cfg(n) } }) },
  piece_added: { run: (n) => Promise.resolve({ ok: true, output: { trigger: "piece_added", config: cfg(n) } }) },

  // Cœur — LLM local réel
  agent: {
    run: async (n, inputs, ctx) => {
      const instruction = str(cfg(n).instruction);
      if (!instruction) return { ok: false, error: "Agent non configuré (instruction vide)" };
      const llm = ctx?.praxia.llm ?? null;
      if (!llm) return { ok: false, error: "Aucun moteur LLM dans le contexte" };
      try {
        const res = await llm.chat({
          model: "praxia-local",
          messages: [
            { role: "system", content: "Tu es un agent juridique. Réponds de façon concise." },
            { role: "user", content: `${instruction}\n\nDonnées en entrée: ${JSON.stringify(inputs).slice(0, 4000)}` },
          ],
        });
        return { ok: true, output: { text: res.message?.content ?? "" } };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? `LLM (Ollama): ${e.message}` : "échec LLM" };
      }
    },
  },

  // Outils — Légifrance & précédents réels si dispo, sinon stub honnête
  legifrance: {
    run: async (n, _i, ctx) => {
      // Forme envoyée sans masquage : sinon `refuseIfRedacted` refuserait un double espace ou « ? ».
      const query = normalizeLegalQueryText(str(cfg(n).query));
      // Même règle que l'assistant : la bibliothèque ne reçoit que des termes de recherche.
      const problem = legalQueryProblem(query);
      if (problem === LEGAL_QUERY_TOO_LONG) {
        return { ok: false, error: `Requête trop longue : ${LEGAL_QUERY_MAX_CHARS} caractères au plus, termes de recherche.` };
      }
      if (problem) return { ok: false, error: "Recherche Légifrance vide" };
      const rawLimit = Number(cfg(n).limit ?? 5);
      const limit = Number.isFinite(rawLimit) ? rawLimit : 5;
      // Serveur seul (même règle que l'assistant) : recherche en ligne en service → le serveur juridique, jamais le
      // pack local. La requête du module est pseudonymisée avant l'envoi, ou refusée, comme à l'écran bibliothèque.
      const remote = ctx?.praxia.remoteLegalSearch;
      if (remote && !localPackAllowed("FR", remote)) {
        try {
          // Un nom retiré au masquage : rien n'est envoyé (une requête tronquée chercherait autre chose).
          const r = await remote.searchRaw({ query, limit, refuseIfRedacted: true });
          if (!r.ok) return { ok: false, error: onlineLibraryMessage(r.error) };
          return {
            ok: true,
            output: { results: r.results, ...(r.removedCount > 0 ? { avertissement: removedNotice(r.sentQuery) } : {}) },
          };
        } catch {
          return { ok: false, error: onlineLibraryMessage("unreachable") };
        }
      }
      const lk = ctx?.praxia.legalKnowledge;
      if (!lk) return honestStub("Légifrance", "bibliothèque légale non montée");
      try {
        const r = await lk.search({ jurisdictionId: "FR", query, limit });
        return { ok: true, output: { results: r } };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : "échec Légifrance" };
      }
    },
  },
  cassation: { run: (n) => Promise.resolve(honestStub("Cour de cassation", `chambre ${str(cfg(n).chamber, "all")}`)) },
  web_search: { run: (n) => Promise.resolve(honestStub("Recherche web", `requête « ${str(cfg(n).query)} »`)) },
  precedents: { run: (n) => Promise.resolve(honestStub("Précédents cabinet", `requête « ${str(cfg(n).query)} »`)) },

  // Logique
  condition: { run: (n, inputs) => Promise.resolve({ ok: true, output: { branch: "true", expr: cfg(n).expression ?? null, inputs } }) },
  loop: { run: (n, inputs) => Promise.resolve({ ok: true, output: { over: cfg(n).over ?? null, inputs } }) },

  // Sorties
  send_email: { run: (n) => Promise.resolve(honestStub("Envoyer email", `→ ${str(cfg(n).to)}`)) },
  create_document: { run: (n) => Promise.resolve(honestStub("Créer document", str(cfg(n).format, "docx"))) },
  notification: { run: (n) => Promise.resolve({ ok: true, output: { notified: true, message: str(cfg(n).message) } }) },
};
