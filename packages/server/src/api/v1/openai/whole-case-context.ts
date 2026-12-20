// Contexte « dossier entier » pour les générations (synthèse, forces…).
//
// Au lieu de ~5 extraits retrouvés par recherche, on lit les pièces EN ENTIER
// (dans l'ordre d'import) jusqu'à un budget de jetons. Une pièce coupée par le
// budget le dit (« (pièce tronquée) »). Toute pièce non lue (faute de place, en
// préparation, en échec, sans texte lisible) est listée avec sa raison dans une
// dernière source, pour que le modèle n'affirme jamais qu'un élément est absent
// d'une pièce qu'il n'a pas lue.
import { effectiveNumCtx, responseReserveTokens } from "../praxia/agent/compaction/conversation-budget.js";
import { getCaseDocumentContent } from "../praxia/cases/documents.js";
import { readCaseDocumentManifest } from "../praxia/cases/manifest.js";
import { hasReadableText } from "../praxia/cases/readable-text.js";
import type { CaseStore } from "../praxia/context.js";
import type { PraxiaSource } from "./system-persona.js";

/** Jetons laissés libres pour la réponse du modèle (au moins ; davantage au-delà de 64k, cf. `responseReserveTokens`). */
export const WHOLE_CASE_OUTPUT_RESERVE_TOKENS = 2048;

export const TRUNCATED_MARK = "(pièce tronquée)";
export const UNREAD_LABEL = "Pièces non lues";

/** En dessous de ce reste (jetons), on ne démarre pas une pièce : elle est listée comme non lue. */
const MIN_USEFUL_TOKENS = 50;

/** Le français tourne autour de 3,3 caractères par jeton : on compte large (÷3). */
const CHARS_PER_TOKEN = 3;

/** Jetons d'en-tête par pièce dans le prompt (« [n] nom », séparateurs). */
const PER_SOURCE_OVERHEAD_TOKENS = 16;

export function estimateWholeCaseTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/**
 * Jetons disponibles pour les pièces : num_ctx moins ce qui est déjà dans le
 * prompt (consignes, sources juridiques, question) et la réserve de sortie.
 * Sans cette marge, Ollama coupe le début du prompt, donc les règles.
 */
export function wholeCaseBudgetTokens(reservedTokens: number, numCtx: number = effectiveNumCtx()): number {
  return Math.max(0, Math.floor(numCtx - reservedTokens - responseReserveTokens(numCtx, WHOLE_CASE_OUTPUT_RESERVE_TOKENS)));
}

type UnreadReason = "place" | "preparation" | "echec" | "sans-texte";

const UNREAD_REASON_LABEL: Record<UnreadReason, string> = {
  place: "faute de place",
  preparation: "en préparation",
  echec: "échec de lecture",
  "sans-texte": "aucun texte lisible (document scanné ?)",
};

const UNREAD_HEADER =
  "Pièces du dossier que tu n'as pas lues. Ne conclus jamais qu'un élément est absent du dossier : il peut figurer dans l'une d'elles.";


export async function loadWholeCaseSources(input: {
  dataDir: string;
  caseId: string;
  cabinetId: string;
  cases: CaseStore;
  budgetTokens: number;
}): Promise<PraxiaSource[]> {
  // praxia_case_id n'est validé qu'en longueur : jamais de chemin hors du dossier des affaires.
  if (!/^[a-f0-9-]{10,}$/i.test(input.caseId) && !/^[a-z0-9][a-z0-9_-]{1,127}$/i.test(input.caseId)) {
    throw new Error("invalid case id");
  }
  const manifest = await readCaseDocumentManifest(input.dataDir, input.caseId);
  const sources: PraxiaSource[] = [];
  const unread: Array<{ name: string; reason: UnreadReason }> = [];
  // Place réservée d'avance pour la liste des pièces non lues (au pire, toutes).
  const unreadListTokens =
    PER_SOURCE_OVERHEAD_TOKENS +
    estimateWholeCaseTokens(UNREAD_LABEL + UNREAD_HEADER) +
    manifest.documents.reduce(
      (n, d) => n + 1 + estimateWholeCaseTokens(`${UNREAD_REASON_LABEL["sans-texte"]} : ${d.originalName}`),
      0,
    );
  let remaining = input.budgetTokens - unreadListTokens;

  for (const document of manifest.documents) {
    if (document.status === "cancelled") continue;
    if (document.status === "failed") {
      unread.push({ name: document.originalName, reason: "echec" });
      continue;
    }
    if (document.status !== "indexed") {
      unread.push({ name: document.originalName, reason: "preparation" });
      continue;
    }
    if (document.chunkCount === 0) {
      unread.push({ name: document.originalName, reason: "sans-texte" });
      continue;
    }
    const { content, truncated } = await getCaseDocumentContent({
      caseId: input.caseId,
      cabinetId: input.cabinetId,
      documentId: document.id,
      dataDir: input.dataDir,
      cases: input.cases,
    });
    if (!hasReadableText(content)) {
      unread.push({ name: document.originalName, reason: "sans-texte" });
      continue;
    }

    const available = remaining - PER_SOURCE_OVERHEAD_TOKENS - estimateWholeCaseTokens(document.originalName);
    if (available < MIN_USEFUL_TOKENS) {
      unread.push({ name: document.originalName, reason: "place" });
      continue;
    }
    remaining -= PER_SOURCE_OVERHEAD_TOKENS + estimateWholeCaseTokens(document.originalName);

    const tokens = estimateWholeCaseTokens(content);
    let snippet = content;
    if (tokens > remaining) {
      // La marque de coupure tient dans la marge d'en-tête.
      snippet = `${content.slice(0, remaining * CHARS_PER_TOKEN).trimEnd()}\n${TRUNCATED_MARK}`;
      remaining = 0;
    } else {
      remaining -= tokens;
      if (truncated) snippet = `${content.trimEnd()}\n${TRUNCATED_MARK}`;
    }
    sources.push({
      n: sources.length + 1,
      type: "document",
      label: document.originalName,
      documentId: document.id,
      snippet,
      score: 1,
    });
  }

  if (unread.length > 0) {
    sources.push({
      n: sources.length + 1,
      type: "document",
      label: UNREAD_LABEL,
      snippet: [
        UNREAD_HEADER,
        ...unread.map((u) => `${UNREAD_REASON_LABEL[u.reason]} : ${u.name}`),
      ].join("\n"),
      score: 1,
    });
  }
  return sources;
}
