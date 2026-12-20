/**
 * Garde de réponse de l'agent (flux UI) :
 *  - retire du texte les pseudo-appels d'outil écrits en clair par un petit modèle
 *    (« [appel chercher_dans_ce_dossier] ») — jamais affichés à l'avocat ;
 *  - retient un crochet ouvert tant qu'il n'est pas fermé (pas de « [Pièce: lettre-lic » brut) ;
 *  - un tour qui se termine sans texte de réponse devient une erreur visible
 *    (`no_answer`), que le renderer affiche avec « Réessayer » et enregistre ;
 *  - `finalNotice` peut ajouter un dernier paragraphe (avertissement) avant `finish`.
 */
import type { UIMessageChunk } from "ai";
import { isUnfulfilledToolIntent } from "./turn-continuation";
import { UNVERIFIED_SOURCE_NOTICE } from "./prompts";
import { AGENT_ERROR_MESSAGES } from "./agent-error";

// Bornes fixes ({0,40}, {2,63}, {0,200}) : retour arrière limité.
// eslint-disable-next-line security/detect-unsafe-regex
const PSEUDO_CALL = /\[\s*(?:appel|outil|tool[_ ]?call|call)(?:\s+(?:de\s+l['’]outil|à|a))?\s*:?\s*([a-z][a-z0-9_]{2,63})[^\]\n]{0,200}\]/gi;

export function stripPseudoToolCalls(text: string): string {
  return text.replace(PSEUDO_CALL, "");
}

/** Outils connus nommés dans des pseudo-appels textuels, dans l'ordre, sans doublon. */
export function pseudoToolCallNames(text: string, toolNames: readonly string[]): string[] {
  const known = new Set(toolNames);
  const found: string[] = [];
  for (const m of text.matchAll(PSEUDO_CALL)) {
    const name = m[1] ?? "";
    if (known.has(name) && !found.includes(name)) found.push(name);
  }
  return found;
}

const DATE_QUESTION = /(?<!\p{L})(?:dates?|audiences?|échéances?|echeances?|délais?|delais?|quand|convocation|calendrier|renvoi|prescription|forclusion)(?!\p{L})/iu;

/** Question sur une date, une audience, une échéance ou un délai. */
export function isDateQuestion(text: string): boolean {
  return DATE_QUESTION.test(text);
}

/** Outils de recherche de la bibliothèque juridique : un tour qui en appelle un a cherché une source. */
const LEGAL_SEARCH_TOOLS: ReadonlySet<string> = new Set(["chercher_bibliotheque_juridique", "resoudre_reference", "chercher_lot_juridique"]);

const DELAY_QUESTION = /(?<!\p{L})(?:délais?|delais?|prescriptions?|prescrit|forclusion)(?!\p{L})/iu;
const DURATION = /(?<!\p{L})(?:\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|quinze|dix-huit|vingt|vingt-quatre|trente|trente-six|quarante-huit|soixante|quelques)\s+(?:jours?|semaines?|mois|ans?|années?)(?!\p{L})/iu;

/**
 * Délai ou prescription donné sans source vérifiée (aucun appel à la bibliothèque
 * juridique) et sans l'avertissement : renvoie l'avertissement à ajouter, sinon null.
 */
export function unverifiedDelayNotice(turn: { question: string; text: string; toolNames: readonly string[] }): string | null {
  if (!DELAY_QUESTION.test(turn.question)) return null;
  if (turn.toolNames.some((t) => LEGAL_SEARCH_TOOLS.has(t))) return null;
  if (turn.text.includes(UNVERIFIED_SOURCE_NOTICE)) return null;
  if (!DURATION.test(turn.text)) return null;
  return `\n\n${UNVERIFIED_SOURCE_NOTICE}`;
}

/**
 * Règle de droit énoncée dans la réponse (et non un fait du dossier) : formule de calcul
 * (« 1/3 de mois », « par année d'ancienneté »), barème ou montant légal, date d'entrée en
 * vigueur d'une réforme, article de code cité. Aucune règle de droit n'est codée ici : on
 * repère seulement la FORME d'une affirmation juridique, pour exiger sa source.
 */
const LEGAL_CLAIMS: readonly RegExp[] = [
  // Formule de calcul : « 1/3 de mois », « 1 / 4 du salaire », « un quart de mois ».
  /\d\s*\/\s*\d+\s*(?:e|ème|eme)?\s*(?:de|du|d['’])\s*(?:mois|salaire)/iu,
  /(?<!\p{L})(?:quarts?|tiers)\s+(?:de|du)\s+(?:mois|salaire)/iu,
  /(?<!\p{L})par\s+(?:année|annee|an)s?\s+d['’]anciennet[ée]/iu,
  // Barème, plafond, formule ou montant légal, et son contraire (« sans formule légale »).
  /(?<!\p{L})(?:barèmes?|baremes?|plafonds?|planchers?|formules?\s+l[ée]gales?|indemnit[ée]s?\s+l[ée]gales?|minimum\s+l[ée]gal|maximum\s+l[ée]gal|taux\s+l[ée]gal)(?!\p{L})/iu,
  // Montant présenté comme calculé : « ~9 900 € », « ≈ 7 500 € », « environ 9 900 € », « soit 9 900 € ».
  /[~≈]\s?\d[\d\s.,]{0,12}€/u,
  /(?<!\p{L})(?:environ|soit)\s+\d[\d\s.,]{0,12}€/iu,
  // Réforme datée : « depuis le 1er août 2024 », ou « À compter du 1er janvier 2020, … » en tête de
  // phrase (« prend effet à compter du 1er octobre », fait d'une pièce, ne compte pas).
  /(?<!\p{L})depuis\s+le\s+1er\s+\p{L}{3,9}\s+(?:19|20)\d{2}/iu,
  /(?:^|[.!?:]\s+|\n\s*)(?:à|a|À)\s+(?:compter|partir)\s+du\s+1er\s+\p{L}{3,9}\s+(?:19|20)\d{2}\s*,/u,
  // « réforme » seule peut être un fait du dossier : seulement datée (« la réforme de 2023 »).
  /(?<!\p{L})r[ée]formes?\s+(?:de|du)\s+(?:19|20)\d{2}/iu,
  /(?<!\p{L})(?:loi|décret|decret|ordonnance)\s+(?:du|n°|no)(?!\p{L})/iu,
  // Article de code cité de mémoire : « L1235-3 », « art. R. 1234-2 », « article 700 du CPC ».
  /(?<![\p{L}\d])[LRD]\.?\s?\d{3,4}-\d/u,
  // Bornes fixes (\d{1,4}), alternatives sans répétition imbriquée : retour arrière limité.
  // eslint-disable-next-line security/detect-unsafe-regex
  /(?<!\p{L})(?:articles?|art\.)\s+\d{1,4}\s+(?:du\s+)?(?:CPC|code)/iu,
];

/**
 * Lot 5 F-1 : toute règle de droit (montant légal, formule, barème, date de réforme, article)
 * ou tout délai donné sans source vérifiée (aucun appel à la bibliothèque juridique) et sans
 * l'avertissement reçoit l'avertissement « à confirmer ». Les faits tirés des pièces (montant
 * d'une pièce, date d'audience) n'en déclenchent pas.
 */
export function unverifiedLegalNotice(turn: { question: string; text: string; toolNames: readonly string[] }): string | null {
  if (turn.toolNames.some((t) => LEGAL_SEARCH_TOOLS.has(t))) return null;
  if (turn.text.includes(UNVERIFIED_SOURCE_NOTICE)) return null;
  if (unverifiedDelayNotice(turn)) return `\n\n${UNVERIFIED_SOURCE_NOTICE}`;
  return LEGAL_CLAIMS.some((re) => re.test(turn.text)) ? `\n\n${UNVERIFIED_SOURCE_NOTICE}` : null;
}

export const NO_ANSWER_ERROR_TEXT = JSON.stringify({ code: "no_answer", message: AGENT_ERROR_MESSAGES.no_answer });

/** Au-delà, un crochet ouvert n'est plus retenu (texte ordinaire). */
const MAX_HOLD = 240;

export interface AnswerGuardOptions {
  /** Noms des outils du tour (détection d'une annonce sans réponse). */
  toolNames: readonly string[];
  /** Paragraphe à ajouter en fin de réponse, ou null. */
  finalNotice?: (turn: { text: string; toolNames: string[] }) => string | null;
}

export function createAnswerGuardTransform(
  options: AnswerGuardOptions,
): TransformStream<UIMessageChunk, UIMessageChunk> {
  const held = new Map<string, string>();
  const pendingTools = new Set<string>();
  const usedTools: string[] = [];
  const callNames = new Map<string, string>();
  let visible = "";
  let awaitingApproval = false;
  let sawError = false;

  const release = (id: string, incoming: string, final: boolean): string => {
    const s = (held.get(id) ?? "") + incoming;
    const open = s.lastIndexOf("[");
    let emit = s;
    let keep = "";
    if (!final && open !== -1 && !s.includes("]", open) && s.length - open <= MAX_HOLD) {
      emit = s.slice(0, open);
      keep = s.slice(open);
    }
    held.set(id, keep);
    const cleaned = stripPseudoToolCalls(emit);
    visible += cleaned;
    return cleaned;
  };

  return new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform(chunk, controller) {
      switch (chunk.type) {
        case "text-delta": {
          const out = release(chunk.id, chunk.delta, false);
          if (out) controller.enqueue({ ...chunk, delta: out });
          return;
        }
        case "text-end": {
          const out = release(chunk.id, "", true);
          held.delete(chunk.id);
          if (out) controller.enqueue({ type: "text-delta", id: chunk.id, delta: out });
          controller.enqueue(chunk);
          return;
        }
        case "tool-input-available":
          pendingTools.add(chunk.toolCallId);
          usedTools.push(chunk.toolName);
          callNames.set(chunk.toolCallId, chunk.toolName);
          break;
        case "tool-output-available":
        case "tool-output-error": {
          // Un appel qui a échoué (exception, ou sortie portant `error` : requête refusée, bibliothèque indisponible)
          // n'est pas une recherche faite : il ne compte pas, l'avertissement « à confirmer » reste possible.
          const failed =
            chunk.type === "tool-output-error" ||
            (typeof chunk.output === "object" && chunk.output !== null && "error" in chunk.output && Boolean((chunk.output as { error?: unknown }).error));
          const name = callNames.get(chunk.toolCallId);
          callNames.delete(chunk.toolCallId);
          const at = failed && name !== undefined ? usedTools.lastIndexOf(name) : -1;
          if (at >= 0) usedTools.splice(at, 1);
          pendingTools.delete(chunk.toolCallId);
          break;
        }
        case "tool-output-denied":
          pendingTools.delete(chunk.toolCallId);
          break;
        case "tool-approval-request":
          awaitingApproval = true;
          break;
        case "error":
        case "abort":
          sawError = true;
          break;
        case "finish": {
          const answered = visible.trim() !== "" && !isUnfulfilledToolIntent(visible, options.toolNames);
          if (!sawError && !awaitingApproval && pendingTools.size === 0) {
            if (!answered) {
              controller.enqueue({ type: "error", errorText: NO_ANSWER_ERROR_TEXT });
            } else {
              const notice = options.finalNotice?.({ text: visible, toolNames: usedTools });
              if (notice) {
                const id = "praxia-notice";
                controller.enqueue({ type: "text-start", id });
                controller.enqueue({ type: "text-delta", id, delta: notice });
                controller.enqueue({ type: "text-end", id });
              }
            }
          }
          break;
        }
        default:
          break;
      }
      controller.enqueue(chunk);
    },
  });
}
