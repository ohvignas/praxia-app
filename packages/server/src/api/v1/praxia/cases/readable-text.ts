/**
 * Vrai si le texte extrait d'une pièce contient autre chose que le titre
 * « # nom » ajouté à la conversion. Faux pour un scan sans OCR utile ou un
 * fichier vide : l'assistant n'a alors rien à lire.
 */
export function hasReadableText(markdown: string): boolean {
  return markdown.replace(/^# [^\n]*\n?/, "").trim().length > 0;
}
