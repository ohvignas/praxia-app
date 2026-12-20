// Remplissage d'un modèle de document : `{{champ}}` → valeur de l'affaire. Fonction pure.

export const TEMPLATE_FIELDS = [
  "date_du_jour",
  "cabinet.nom",
  "client.nom",
  "client.adresse",
  "affaire.reference",
  "affaire.objet",
  "affaire.juridiction",
  "partie_adverse",
  "avocat_adverse",
  "honoraires.mode",
  "honoraires.taux_horaire",
  "honoraires.forfait",
  "honoraires.resultat",
] as const;

export type TemplateField = (typeof TEMPLATE_FIELDS)[number];

const FIELD_SET: ReadonlySet<string> = new Set(TEMPLATE_FIELDS);

/** Nom du champ tel que l'avocat le lit dans le repère « [à compléter : …] » (et dans le Word exporté). */
export const TEMPLATE_FIELD_MARK_LABELS: Record<TemplateField, string> = {
  date_du_jour: "date du jour",
  "cabinet.nom": "nom du cabinet",
  "client.nom": "nom du client",
  "client.adresse": "adresse du client",
  "affaire.reference": "référence de l'affaire",
  "affaire.objet": "objet de l'affaire",
  "affaire.juridiction": "juridiction",
  partie_adverse: "partie adverse",
  avocat_adverse: "avocat adverse",
  "honoraires.mode": "mode d'honoraires",
  "honoraires.taux_horaire": "taux horaire",
  "honoraires.forfait": "forfait",
  "honoraires.resultat": "honoraire de résultat",
};
const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;

export interface FilledTemplate {
  text: string;
  /** Champs connus restés vides, dans l'ordre de première apparition, sans doublon. */
  missing: TemplateField[];
}

/**
 * Remplace chaque `{{champ}}` connu par sa valeur. Un champ sans valeur devient
 * `[à compléter : nom du champ en français]` et est listé dans `missing`. Un `{{inconnu}}` reste tel quel.
 * Une seule passe : une valeur qui contient `{{…}}` n'est pas réinterprétée.
 */
export function fillTemplate(body: string, values: Partial<Record<TemplateField, string>>): FilledTemplate {
  const missing: TemplateField[] = [];
  const text = body.replace(PLACEHOLDER, (whole: string, name: string) => {
    if (!FIELD_SET.has(name)) return whole;
    const field = name as TemplateField;
    const value = values[field]?.trim();
    if (value) return value;
    if (!missing.includes(field)) missing.push(field);
    return `[à compléter : ${TEMPLATE_FIELD_MARK_LABELS[field]}]`;
  });
  return { text, missing };
}
