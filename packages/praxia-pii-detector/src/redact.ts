// Génère un texte rédacté en remplaçant chaque PII par un token typé.
import type { PiiEntity, PiiType } from "./types.js";

// Libellés français des tokens de redaction.
const LABELS: Record<PiiType, string> = {
  person_name: "personne",
  address: "adresse",
  phone: "téléphone",
  email: "email",
  siret: "siret",
  siren: "siren",
  nir: "nir",
  rg_number: "n° de rôle",
  neq: "neq",
  ramq: "ramq",
  nas: "nas",
  iban: "iban",
  credit_card: "carte",
  organization: "organisation",
};

export interface RedactResult {
  redactedText: string;
  /** Mapping token → valeur originale (pour audit local uniquement). */
  tokenMap: Map<string, string>;
}

/**
 * Construit le texte rédacté. Les entités identiques (même `value`) partagent
 * le même numéro pour garder la lisibilité (« Maitre Dupont … [personne 1] …
 * a déclaré [personne 1] non responsable »).
 *
 * @param text texte d'origine
 * @param entities entités déjà dédupées et triées par `start` croissant
 * @returns texte rédacté + mapping token→valeur (à conserver localement uniquement)
 */
export function redact(text: string, entities: PiiEntity[]): RedactResult {
  const counters = new Map<PiiType, number>();
  const valueToToken = new Map<string, string>();
  const tokenMap = new Map<string, string>();

  // Construit le texte rédacté par recomposition (les offsets restent valides
  // tant qu'on n'a pas encore touché au texte).
  let out = "";
  let cursor = 0;
  for (const e of entities) {
    if (e.start < cursor) continue; // skip chevauchements résiduels
    out += text.slice(cursor, e.start);
    const key = `${e.type}:${e.value}`;
    let token = valueToToken.get(key);
    if (!token) {
      const next = (counters.get(e.type) ?? 0) + 1;
      counters.set(e.type, next);
      token = `[${LABELS[e.type]} ${next}]`;
      valueToToken.set(key, token);
      tokenMap.set(token, e.value);
    }
    out += token;
    cursor = e.end;
  }
  out += text.slice(cursor);
  return { redactedText: out, tokenMap };
}
