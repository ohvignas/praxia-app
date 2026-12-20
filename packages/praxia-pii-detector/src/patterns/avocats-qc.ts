// Patterns Pack Avocats Québec / Canada.
import { luhnCheck, type PatternDef } from "./common.js";

function strip(s: string): string {
  return s.replace(/[\s\-.]/g, "");
}

/**
 * NAS canadien — 9 chiffres, Luhn-valid, premier chiffre n'est pas 0 ni 8.
 * Source : https://www.canada.ca/fr/emploi-developpement-social/services/numero-assurance-sociale.html
 */
function validateNas(match: string): boolean {
  const digits = strip(match);
  if (digits.length !== 9) return false;
  if (digits.startsWith("0") || digits.startsWith("8")) return false;
  return luhnCheck(digits);
}

/**
 * NEQ (numéro d'entreprise du Québec) — 10 chiffres, premier toujours 1 ou 2.
 * Pas de clé Luhn officielle publique → on valide juste la forme.
 */
function validateNeq(match: string): boolean {
  const digits = strip(match);
  return digits.length === 10 && /^[12]/.test(digits);
}

/**
 * RAMQ (Régie de l'assurance maladie du Québec) — 12 caractères :
 *   LLLLYYMMDDXX où L = 4 premières lettres du nom, YYMMDD = naissance, XX = ordre.
 *   Femmes : MM += 50.
 */
function validateRamq(match: string): boolean {
  const cleaned = match.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{4}\d{2}(?:0\d|1[0-2]|5\d|6[0-2])\d{2}\d{2}$/.test(cleaned)) return false;
  // Validation MM (50-62 = femmes, 1-12 = hommes)
  const mm = Number.parseInt(cleaned.slice(6, 8), 10);
  return (mm >= 1 && mm <= 12) || (mm >= 51 && mm <= 62);
}

export const QC_PATTERNS: PatternDef[] = [
  {
    // NAS — séparateurs autorisés
    type: "nas",
    regex: /\b\d{3}[\s.-]?\d{3}[\s.-]?\d{3}\b/g,
    validate: validateNas,
  },
  {
    // NEQ — 10 chiffres avec séparateurs
    type: "neq",
    // eslint-disable-next-line security/detect-unsafe-regex -- bounded {9}, separators are optional single chars
    regex: /\b[12](?:\d[\s.]?){9}\b/g,
    validate: validateNeq,
  },
  {
    // RAMQ — 4 lettres + 8 chiffres (séparateur espace optionnel)
    type: "ramq",
    regex: /\b[A-Za-z]{4}\s?\d{4}\s?\d{4}\b/g,
    validate: validateRamq,
  },
  {
    // Téléphone Amérique du Nord (Québec incl.) : NPA-NXX-XXXX avec ou sans +1
    type: "phone",
    // eslint-disable-next-line security/detect-unsafe-regex -- alternations are simple char classes, no nested loops
    regex: /\b(?:\+?1[\s.-]?)?\(?[2-9]\d{2}\)?[\s.-]?[2-9]\d{2}[\s.-]?\d{4}\b/g,
  },
  {
    // Adresse Québec/Canada — heuristique large
    type: "address",
    regex:
      /\b\d{1,5}\s+[A-Za-zÀ-ÖØ-öø-ÿ'\-\s]{2,60}(?:rue|avenue|av\.?|boulevard|boul\.?|chemin|ch\.?|route|rte|place|allée|impasse)\b[^,]{0,40},?\s*[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/gi,
  },
];
