import type { DetectionCache } from "@praxia/pii-detector";
import type { OnlineChatOptions } from "../../../openai/handler-context.js";
import { ensureFactsPreserved } from "./fact-guard.js";
import { maskedWords, maxMaskedWords, type ChunkLimits } from "./summary-chunks.js";

export interface ChatLike {
  chat(input: {
    model: string;
    messages: ReadonlyArray<{ role: "system" | "user"; content: string; parts?: readonly string[] }>;
    signal?: AbortSignal;
    online?: OnlineChatOptions;
  }): Promise<{ message: { content: string }; done_reason?: string }>;
}

const SUMMARY_INSTRUCTION = `Tu es un assistant qui condense une conversation juridique pour libérer du contexte.
Produis un résumé FACTUEL et STRUCTURÉ, en français, avec exactement ces sections (garde-les même vides) :
## Faits clés
## Décisions / consignes
## Entités & dossiers (noms, références, montants, dates)
## Questions ouvertes
Sois bref mais ne perds AUCUN chiffre, nom propre, référence de dossier ni montant.
Si un résumé précédent est fourni, INTÈGRE-le (ne le répète pas tel quel, fusionne).`;
const PREVIOUS = "Résumé précédent à fusionner :\n";
const NEXT = "\n\nNouveaux échanges à intégrer :";
const FIRST = "Échanges à résumer :";

/** Morceau le plus long, quelle que soit la fenêtre : borne la durée et le prix d'un appel (environ 80 000 jetons). */
const MAX_CHUNK_CHARS = 240_000;
/** Compté bas (le français tourne autour de 3,3) : un morceau ne déborde pas la fenêtre. */
const CHARS_PER_TOKEN = 3;

/** Taille du résumé gardé (jetons estimés) : 1/16 de la fenêtre, entre 512 et 4 096. */
export function maxSummaryTokens(numCtx: number): number {
  return Math.min(4_096, Math.max(512, Math.floor(numCtx / 16)));
}

/** Jetons que le modèle peut écrire par morceau (réflexion éventuelle comprise) : 1/4 de la fenêtre, 16 384 au plus. */
export function maxOutputTokens(numCtx: number): number {
  return Math.min(16_384, Math.floor(numCtx / 4));
}

/** Texte envoyé au modèle → masqué ; `cache` : analyses déjà faites pour la conversation (moteur en ligne). */
export interface SummaryMasking {
  cache?: DetectionCache;
}

/** Place restante pour les échanges d'un morceau, consigne et résumé précédent déduits. */
export function chunkLimits(numCtx: number, previousSummary: string | null, masking: SummaryMasking | null): ChunkLimits {
  const fixed = [instruction(numCtx), PREVIOUS, previousSummary ?? "", NEXT];
  const fixedChars = fixed.reduce((n, t) => n + t.length, 0);
  const room = (numCtx - maxOutputTokens(numCtx)) * CHARS_PER_TOKEN - fixedChars;
  return {
    maxChars: Math.max(1_000, Math.min(MAX_CHUNK_CHARS, room)),
    maxWords: masking ? maxMaskedWords() - maskedWords(fixed, masking.cache) : Infinity,
    wordsOf: (text) => (masking ? maskedWords([text], masking.cache) : 0),
  };
}

function instruction(numCtx: number): string {
  return `${SUMMARY_INSTRUCTION}\nLongueur : ${Math.floor(maxSummaryTokens(numCtx) / 2)} mots au plus.`;
}

/** Résume un morceau (fusionné au résumé précédent). Réponse coupée ou interrompue par le fournisseur : erreur. */
export async function summarizeConversation(args: {
  llm: ChatLike;
  model: string;
  previousSummary: string | null;
  messages: ReadonlyArray<{ role: string; content: string }>;
  numCtx?: number;
  masking?: SummaryMasking | null;
  signal?: AbortSignal;
}): Promise<string> {
  const numCtx = args.numCtx ?? 8_192;
  // Chaque texte reste une partie séparée : identique à celui déjà envoyé dans le fil, il n'est pas analysé deux fois.
  const parts = [
    ...(args.previousSummary ? [PREVIOUS, args.previousSummary, NEXT] : [FIRST]),
    ...args.messages.flatMap((m) => [`\n${m.role.toUpperCase()}: `, m.content]),
  ];
  const cache = args.masking?.cache;
  const res = await args.llm.chat({
    model: args.model,
    messages: [
      { role: "system", content: instruction(numCtx) },
      { role: "user", content: parts.join(""), ...(cache ? { parts } : {}) },
    ],
    ...(args.signal ? { signal: args.signal } : {}),
    ...(cache ? { online: { detectionCache: cache, maxTokens: maxOutputTokens(numCtx), reasoning: "none" as const } } : {}),
  });
  if (res.done_reason !== undefined && res.done_reason !== "stop") throw new Error(`résumé interrompu (${res.done_reason})`);

  // Filet anti-omission : re-injecte en annexe les faits saillants (montants, dates,
  // references) absents du resume produit par le modele. Ne fait rien sur resume vide.
  return ensureFactsPreserved(
    res.message.content.trim(),
    [args.previousSummary ?? "", ...args.messages.map((m) => m.content)],
    maxSummaryTokens(numCtx) * 4,
  );
}
