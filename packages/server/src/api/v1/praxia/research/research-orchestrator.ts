// Orchestrateur « Recherche approfondie » — boucle agent locale, 100 % souveraine.
//
// plan (LLM → JSON) → retrieve (pièces + biblio juridique) → réflexion → ... → STOP.
// Garde-fous : cap d'itérations, arrêt si plus aucun nouveau hit, parsing défensif
// (le modèle local peut produire du JSON sale). Accumule des sources numérotées.
import type { PraxiaSource } from "../../openai/system-persona.js";
import type { PraxiaResearchStep } from "../../openai/openai-types.js";
import type { PraxiaEvidenceHit } from "../cases/document-model.js";
import type { LegalSearchHit } from "@praxia/legal-knowledge";

interface DeepResearchLlm {
  chat(input: {
    model: string;
    messages: readonly { role: "system" | "user" | "assistant"; content: string }[];
  }): Promise<{ message: { role: "assistant"; content: string } }>;
}

export interface DeepResearchInput {
  question: string;
  caseFile: unknown;
  llm: DeepResearchLlm;
  retrieveDocs: (query: string) => Promise<PraxiaEvidenceHit[]>;
  retrieveLegal: (query: string) => Promise<LegalSearchHit[]>;
  maxIters?: number;
  onStep?: (step: PraxiaResearchStep) => void;
}

export interface DeepResearchResult {
  sources: PraxiaSource[];
}

/** Parse défensif du plan : JSON `{query}`/`{stop}` ou, à défaut, sortie brute = requête. */
export function parsePlan(raw: string): { query?: string; stop?: boolean } {
  try {
    const obj = JSON.parse(raw) as { query?: unknown; stop?: unknown };
    if (obj.stop === true) return { stop: true };
    return typeof obj.query === "string" && obj.query.trim().length > 0
      ? { query: obj.query.trim() }
      : { stop: true };
  } catch {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || /^(stop|fini|termin)/i.test(trimmed)) return { stop: true };
    return { query: trimmed.slice(0, 200) };
  }
}

/** Convertit des hits (pièces puis juridique) en sources numérotées 1-based. */
export function hitsToSources(docHits: PraxiaEvidenceHit[], legalHits: LegalSearchHit[]): PraxiaSource[] {
  const sources: PraxiaSource[] = [];
  let n = 1;
  for (const h of docHits) {
    sources.push({
      n: n++,
      type: "document",
      label: h.sourceLabel,
      documentId: h.documentId,
      ...(h.pageRange ? { page: h.pageRange } : {}),
      snippet: h.snippet,
      score: h.score,
    });
  }
  for (const h of legalHits) {
    sources.push({
      n: n++,
      type: "legal",
      label: `${h.citation} — ${h.title}`,
      url: h.url,
      snippet: h.text.slice(0, 700),
      score: h.score,
    });
  }
  return sources;
}

export async function runDeepResearch(input: DeepResearchInput): Promise<DeepResearchResult> {
  const maxIters = input.maxIters ?? 4;
  const seenChunk = new Set<string>();
  const seenLegal = new Set<string>();
  const docHits: PraxiaEvidenceHit[] = [];
  const legalHits: LegalSearchHit[] = [];
  let stepIndex = 0;

  for (let iter = 0; iter < maxIters; iter++) {
    const acquired = [...docHits.map((h) => h.sourceLabel), ...legalHits.map((h) => h.citation)].join("; ");
    const planRaw = (
      await input.llm.chat({
        model: "praxia-local",
        messages: [
          {
            role: "system",
            content:
              'Tu planifies une recherche documentaire juridique locale. Réponds en JSON strict : {"query":"..."} pour la prochaine sous-recherche, ou {"stop":true} si l\'information déjà acquise suffit à répondre. Aucune prose hors du JSON.',
          },
          { role: "user", content: `Question : ${input.question}\nDéjà trouvé : ${acquired || "(rien)"}` },
        ],
      })
    ).message.content;

    const plan = parsePlan(planRaw);
    if (plan.stop || !plan.query) break;

    const runningStep: PraxiaResearchStep = { index: stepIndex++, label: `Recherche : ${plan.query}`, status: "running" };
    input.onStep?.(runningStep);

    const [docs, legal] = await Promise.all([input.retrieveDocs(plan.query), input.retrieveLegal(plan.query)]);
    let added = 0;
    for (const h of docs) {
      if (!seenChunk.has(h.chunkId)) {
        seenChunk.add(h.chunkId);
        docHits.push(h);
        added++;
      }
    }
    for (const h of legal) {
      if (!seenLegal.has(h.id)) {
        seenLegal.add(h.id);
        legalHits.push(h);
        added++;
      }
    }

    input.onStep?.({ index: runningStep.index, label: `Lecture de ${docs.length + legal.length} source(s)`, status: "done" });
    if (added === 0) break; // plus aucun élément neuf → convergence
  }

  return { sources: hitsToSources(docHits, legalHits) };
}
