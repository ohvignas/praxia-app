import type { ConclusionsPromptInput } from "@/hooks/useConclusionsDraft";

/**
 * Garde-fou après génération des conclusions : repère une demande du dispositif
 * (ou une demande adressée au juge) qui sert la partie adverse. Heuristique
 * volontairement étroite : elle signale, elle ne corrige pas.
 */

const STOP_WORDS = new Set(["sas", "sarl", "sa", "sci", "eurl", "société", "societe", "monsieur", "madame", "les", "des"]);
// Bornes fixes : retour arrière limité.
const VALIDATES_GROSS_MISCONDUCT = /(?:reconna[iî](?:tre|ssance)|retenir|dire|déclarer|juger|constater|prononcer|confirmer|valider)[^\n;]{0,160}?faute\s+(?:grave|lourde)/giu;
// Reste de la proposition après « faute grave » : jusqu'à « ; », fin de ligne ou fin de phrase
// (un point après « M », « Me », « Mme » ou suivi d'une minuscule ne termine pas la phrase).
// Alternatives disjointes (caractère ordinaire / point), borne {0,200}, ancrage sticky : pas de retour arrière exponentiel.
// eslint-disable-next-line security/detect-unsafe-regex
const CLAUSE_REST = /(?:[^\n;.]|\.(?=\s*\p{Ll})|(?<=(?<!\p{L})(?:M|Me|Mme))\.){0,200}/uy;
const NEGATION = /(?<!\p{L})(?:ne|n['’]|pas|absence|sans|aucune?|non|dépourvue?|injustifiée?|écarter)(?!\p{L})/iu;
const REQUEST_TO_JUDGE = /[^.\n]*demand\p{L}*\s+(?:à|au|aux)\s+(?:la\s+juridiction|juge|conseil|tribunal|cour)[^.\n]*/giu;

function nameTokens(name: string): string[] {
  return name
    .replace(/\([^)]*\)/g, " ")
    .split(/[\s,]+/)
    .map((w) => w.replace(/[.']/g, "").trim())
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w.toLowerCase()));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Passages examinés : le dispositif (ou tout le texte sans dispositif) + les demandes faites au juge. */
function requestPassages(draft: string): string {
  const idx = draft.search(/PAR\s+CES\s+MOTIFS/i);
  const dispositif = idx === -1 ? draft : draft.slice(idx);
  const requests = draft.match(REQUEST_TO_JUDGE) ?? [];
  return [dispositif, ...requests].join("\n");
}

export function detectsAdverseThesis(draft: string, representation: ConclusionsPromptInput): boolean {
  if (!draft.trim()) return false;
  const passages = requestPassages(draft);

  // Client demandeur : demander au juge de retenir la faute grave = thèse de l'adverse.
  if (representation.clientRole === "demandeur") {
    for (const m of passages.matchAll(VALIDATES_GROSS_MISCONDUCT)) {
      CLAUSE_REST.lastIndex = (m.index ?? 0) + m[0].length;
      const rest = CLAUSE_REST.exec(passages)?.[0] ?? "";
      if (!NEGATION.test(m[0] + rest)) return true;
    }
  }

  // Débouter ou condamner le client lui-même.
  for (const token of nameTokens(representation.clientName)) {
    // « Condamner la société à payer à M. Durand » / « sa demande contre M. Durand » : le client n'est pas visé.
    // Jeton échappé (escapeRegExp), bornes fixes.
    // eslint-disable-next-line security/detect-non-literal-regexp
    const against = new RegExp(`(?:débouter|condamner)\\s+(?:(?!\\s(?:à|au|aux|contre)\\s)[^\\n;]){0,60}?${escapeRegExp(token)}`, "iu");
    if (against.test(passages)) return true;
  }
  return false;
}
