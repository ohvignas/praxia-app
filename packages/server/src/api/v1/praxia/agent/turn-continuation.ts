/**
 * Détecte une étape où le modèle ANNONCE une recherche (« Je vais utiliser l'outil … »,
 * « Veuillez patienter ») au lieu de la faire : l'étape finit sans appel d'outil et
 * l'utilisateur reste devant une promesse. La route relance alors UNE fois, en
 * forçant un appel d'outil.
 */

const PROMISE = /je vais (?:utiliser|consulter|chercher|rechercher|ouvrir|lire)|veuillez patienter/i;

/** Phrases (ponctuation forte ou saut de ligne) non vides, dans l'ordre. */
function sentencesOf(text: string): string[] {
  return text
    .split(/[.!?…]+(?:\s+|$)|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.replace(/[^\p{L}\p{N}]/gu, "").length >= 3);
}

export function isUnfulfilledToolIntent(text: string, toolNames: readonly string[]): boolean {
  const lowerNames = toolNames.map((n) => n.toLowerCase());
  const isIntent = (sentence: string): boolean => {
    const lower = sentence.toLowerCase();
    return PROMISE.test(sentence) || lowerNames.some((n) => lower.includes(n));
  };
  const sentences = sentencesOf(text);
  const first = sentences.findIndex(isIntent);
  if (first === -1) return false;
  // Une phrase de réponse (ni promesse ni nom d'outil) après la promesse = l'étape a répondu.
  return sentences.slice(first + 1).every(isIntent);
}
