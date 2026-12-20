// Banc procès (PRAXIA_BANC_LIENS_INERTES=1, posée par buildInstanceEnv du banc, lue par vite.config.ts) : les liens
// externes des réponses, des courriels et des Réglages ne sont pas cliquables, l'adresse est affichée en texte. Un
// avocat simulé ne peut donc pas sortir de son Praxia par un clic. Sans la variable : rien ne change.
declare const __PRAXIA_BANC_LIENS_INERTES__: boolean | undefined;

export function liensInertes(): boolean {
  return (
    typeof __PRAXIA_BANC_LIENS_INERTES__ !== "undefined" && __PRAXIA_BANC_LIENS_INERTES__ === true
  );
}

/**
 * Lien qui sort de la page : résolu comme le navigateur le ferait (barres obliques inverses, tabulations, espaces,
 * schémas `javascript:`/`data:` à origine opaque…), il mène à une autre origine que celle de la page. Illisible :
 * externe.
 */
export function estLienExterne(href: string | null | undefined): boolean {
  if (typeof href !== "string") return false;
  const ici =
    typeof location !== "undefined" && location.origin !== "null"
      ? location.href
      : "http://praxia.invalid/";
  try {
    return new URL(href, ici).origin !== new URL(ici).origin;
  } catch {
    return true;
  }
}

const ENTITES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const echapper = (s: string): string => s.replace(/[&<>"']/g, (c) => ENTITES[c] ?? c);

function hrefDe(attributs: string): string | null {
  const m = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributs);
  if (!m) return null;
  const brut = m[1] ?? m[2] ?? m[3] ?? "";
  return brut
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/**
 * HTML d'un courriel : chaque `<a …>texte</a>` devient `<span>texte (adresse)</span>`, sans lien, ni cible, ni
 * attribut. Les `<base>` et `<area>` sont retirés.
 */
export function neutraliserLiensHtml(html: string): string {
  const pile: (string | null)[] = [];
  // Attributs entre guillemets lus d'un bloc : un `>` dans une valeur ne ferme pas la balise.
  const ATTRS = `((?:[^>"']|"[^"]*"|'[^']*')*)`;
  return html
    .replace(new RegExp(`<base\\b${ATTRS}>`, "gi"), "")
    .replace(new RegExp(`<area\\b${ATTRS}>`, "gi"), "")
    .replace(
      new RegExp(`<a\\b${ATTRS}>|<\\/a\\s*>`, "gi"),
      (_balise, attributs: string | undefined) => {
        if (attributs !== undefined) {
          pile.push(hrefDe(attributs));
          return '<span class="lien-inerte">';
        }
        if (pile.length === 0) return "";
        const href = pile.pop();
        return href && estLienExterne(href)
          ? ` <span class="lien-inerte-adresse">(${echapper(href)})</span></span>`
          : "</span>";
      },
    );
}
