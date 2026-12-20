/**
 * Filet d'affichage : un petit modèle écrit parfois un appel d'outil en texte
 * (« [appel chercher_dans_ce_dossier] »). Le serveur le retire du flux ; ceci le
 * retire aussi des fils déjà enregistrés. Une citation ou un appel pas encore
 * fermés en fin de texte (flux en cours) sont masqués jusqu'à leur fermeture.
 */
// Bornes fixes : retour arrière limité.
// eslint-disable-next-line security/detect-unsafe-regex
const PSEUDO_CALL = /\[\s*(?:appel|outil|tool[_ ]?call|call)(?:\s+(?:de\s+l['’]outil|à|a))?\s*:?\s*[a-z][a-z0-9_]{2,63}[^\]\n]{0,200}\]/gi;
const OPEN_TAIL = /\[\s*(?:Pièce|appel|outil)[^\]\n]{0,240}$/i;

/**
 * Pendant le flux, un « ** » (ou « * ») ouvert dont le texte n'est pas encore arrivé s'affiche tel quel.
 * On le masque : gras/italique complets inchangés, blocs de code intacts, puce « * » seule retirée.
 */
export function hideOpenEmphasis(text: string): string {
  if (!text.includes("*")) return text;
  // Bloc de code non fermé : tout y est littéral.
  if ((text.match(/```/g) ?? []).length % 2 === 1) return text;
  // Ligne qui ne contient que des astérisques en fin de texte (ouverture ou puce pas encore suivie de texte).
  let out = text.replace(/(^|\n)[ \t]*\*{1,2}$/, "$1");
  // Gras ouvert sans fermeture : le dernier « ** » est l'ouvrant orphelin (hors code en ligne et blocs de code).
  if (!out.includes("`") && (out.match(/\*\*/g) ?? []).length % 2 === 1) {
    const at = out.lastIndexOf("**");
    out = out.slice(0, at) + out.slice(at + 2);
  }
  return out;
}

export function stripPseudoToolCalls(text: string): string {
  return hideOpenEmphasis(text.replace(PSEUDO_CALL, "").replace(OPEN_TAIL, ""));
}
