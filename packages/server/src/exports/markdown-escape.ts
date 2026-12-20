// Échappement Markdown du texte saisi (valeurs de l'affaire, texte d'un modèle) avant sa
// conversion en Word : le texte ressort tel qu'il a été tapé, sans titre, liste ni italique.

/** Caractères qui déclenchent une mise en forme Markdown où qu'ils soient dans la ligne. */
const INLINE_SPECIAL = /[\\`*_[\]<>|~#&]/g;

function escapeInline(value: string): string {
  return value.replace(INLINE_SPECIAL, "\\$&");
}

/** Valeur sur une seule ligne (cellule de tableau, ligne d'en-tête) : sauts de ligne fusionnés. */
export function plainText(value: string): string {
  return escapeInline(value.replace(/\s*[\r\n]+\s*/g, " ").trim());
}

/**
 * Texte sur plusieurs lignes : chaque ligne est gardée, et un début de ligne qui ouvrirait
 * une liste (« - », « + », « 3. », « 3) ») ou un soulignement de titre (« === », « --- »)
 * est neutralisé. `#`, `*`, `_`, `>` sont déjà échappés partout.
 */
export function escapeMarkdownText(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      escapeInline(line)
        .replace(/^(\s*)([-+=])/, "$1\\$2")
        .replace(/^(\s*\d+)([.)])/, "$1\\$2"),
    )
    .join("\n");
}
