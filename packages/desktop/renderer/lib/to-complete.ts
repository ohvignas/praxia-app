import { TEMPLATE_FIELD_LABELS } from "@/lib/api/templates";

/**
 * Repère laissé dans un texte à relire : « [à compléter] » ou « [à compléter : adresse du client] ». Deux expressions
 * simples (sans quantificateurs imbriqués) : un crochet candidat sur une ligne, puis sa forme exacte.
 */
const TO_COMPLETE_CANDIDATE = /\[a completer[^\]\n]*\]/gi;
const TO_COMPLETE_EXACT = /^\[a completer\s*(?::|\]$)/i;

/** Texte sans accents (décomposés ou non) : « [A compléter] », « [a completer] » et « [à compléter] » se valent. */
function withoutAccents(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "");
}

/** Nombre de repères « [à compléter …] » encore présents dans le texte, avec ou sans accents. */
export function countToComplete(text: string): number {
  return (withoutAccents(text).match(TO_COMPLETE_CANDIDATE) ?? []).filter((m) => TO_COMPLETE_EXACT.test(m)).length;
}

/** Repère écrit par le serveur pour un champ de modèle vide (même libellé, en minuscule initiale). */
export function toCompleteMark(field: string): string {
  const label = TEMPLATE_FIELD_LABELS[field] ?? field;
  return `[à compléter : ${label.charAt(0).toLowerCase()}${label.slice(1)}]`;
}

/** Phrase d'avertissement avant un export : « 1 repère … figure » / « 2 repères … figurent ». */
export function toCompleteWarning(count: number): string {
  return count > 1
    ? `${count} repères « [à compléter : …] » figurent encore dans le texte. Ils apparaîtront tels quels dans le document.`
    : `1 repère « [à compléter : …] » figure encore dans le texte. Il apparaîtra tel quel dans le document.`;
}

/** Confirmation de succès d'un export. */
export function exportDoneMessage(filename: string): string {
  return `Fichier « ${filename} » créé.`;
}
