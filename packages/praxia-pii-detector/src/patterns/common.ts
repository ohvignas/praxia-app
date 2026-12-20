// Patterns regex génériques (multi-juridiction).
import type { PiiType } from "../types.js";

export interface PatternDef {
  type: PiiType;
  /** Regex avec capture group obligatoire en position 0 (le match entier). */
  regex: RegExp;
  /** Validation supplémentaire post-match. Renvoie `true` si on garde la détection. */
  validate?: (match: string) => boolean;
}

/**
 * Algorithme de Luhn (mod 10) — valide les numéros à chiffre de contrôle :
 * SIRET, SIREN, NAS canadien, cartes bancaires.
 * On accepte uniquement les chiffres (les espaces/tirets doivent être nettoyés avant).
 */
export function luhnCheck(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number.parseInt(digits.charAt(i), 10);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

/** Strip espaces, tabs, tirets, points (utilisé avant Luhn). */
function stripSeparators(s: string): string {
  return s.replace(/[\s\-.]/g, "");
}

// ----- Patterns génériques -----------------------------------------

export const COMMON_PATTERNS: PatternDef[] = [
  {
    // RFC 5322 simplifié — suffisant pour PII detection
    type: "email",
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    // Courriel déguisé : « jean.dupont [at] cabinet [dot] fr », « jean(at)cabinet.fr »,
    // « jean [arobase] cabinet (point) fr ». Quantificateurs d'espaces bornés.
    type: "email",
    // eslint-disable-next-line security/detect-unsafe-regex -- bounded {0,3} separators
    regex: /\b[A-Za-z0-9._%+-]+[ \t]{0,3}[[({][ \t]{0,3}(?:at|arobase)[ \t]{0,3}[\])}][ \t]{0,3}[A-Za-z0-9-]+(?:[ \t]{0,3}(?:\.|[[({][ \t]{0,3}(?:dot|point)[ \t]{0,3}[\])}])[ \t]{0,3}[A-Za-z0-9-]+){1,4}\b/gi,
  },
  {
    // IBAN : 2 lettres pays + 2 contrôle + 11..30 alphanum (FR=27, BE=16, CH=21, etc.)
    // Quantificateurs bornés ({2,7} et {1,4}) → ReDoS borné. Validé sur input juridique typique.
    type: "iban",
    // eslint-disable-next-line security/detect-unsafe-regex -- bounded quantifiers, no truly unbounded backtracking
    regex: /\b[A-Z]{2}\d{2}(?:[\s]?[A-Z0-9]{4}){2,7}(?:[\s]?[A-Z0-9]{1,4})?\b/g,
    validate: (m) => stripSeparators(m).length >= 15 && stripSeparators(m).length <= 34,
  },
  {
    // Carte bancaire — Luhn + 13..19 chiffres (séparateurs autorisés)
    type: "credit_card",
    // eslint-disable-next-line security/detect-unsafe-regex -- bounded {13,19}, lazy separator
    regex: /\b(?:\d[ -]*?){13,19}\b/g,
    validate: (m) => {
      const digits = stripSeparators(m);
      return digits.length >= 13 && digits.length <= 19 && luhnCheck(digits);
    },
  },
];
