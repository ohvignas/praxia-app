// Patterns Pack Avocats France.
import { luhnCheck, type PatternDef } from "./common.js";

function strip(s: string): string {
  return s.replace(/[\s\-.]/g, "");
}

/**
 * NIR (numéro de sécurité sociale français) — 15 chiffres avec clé.
 * Format : SYYMMLLOOOCCCKK
 *   S : 1=H, 2=F
 *   YY : année naissance
 *   MM : mois (01-12, 20 pour cas particuliers, 30+ pour personnes morales très rares)
 *   LL : département (01-95, 2A/2B = 19/18 ou 96/97 selon génération, 99=étranger)
 *   OOO : commune (001-999)
 *   CCC : ordre (001-999)
 *   KK : clé (00-97, 97 - (NIR sur 13 chiffres mod 97))
 *
 * Validation : NIR % 97 + KK === 97 (où le numéro principal exclut KK).
 * Cas Corse : 2A → 19, 2B → 18 (substitution avant calcul mod 97).
 */
function validateNir(match: string): boolean {
  const cleaned = strip(match).toUpperCase();
  if (!/^[12]\d{2}(?:0\d|1[0-2]|[2-9]\d)(?:\d{2}|2A|2B)\d{6}\d{2}$/.test(cleaned)) return false;
  // Substitution Corse
  const normalized = cleaned.replace(/2A/, "19").replace(/2B/, "18");
  const body = normalized.slice(0, 13);
  const key = Number.parseInt(normalized.slice(13, 15), 10);
  const mod = BigInt(body) % 97n;
  const expected = mod === 0n ? 0n : 97n - mod;
  return Number(expected) === key;
}

export const FR_PATTERNS: PatternDef[] = [
  {
    // SIRET : 14 chiffres, Luhn-valid (chaque chiffre, sans rang spécial)
    type: "siret",
    regex: /\b\d{3}[\s.]?\d{3}[\s.]?\d{3}[\s.]?\d{5}\b/g,
    validate: (m) => {
      const digits = strip(m);
      return digits.length === 14 && luhnCheck(digits);
    },
  },
  {
    // SIREN : 9 chiffres Luhn-valid
    type: "siren",
    regex: /\b\d{3}[\s.]?\d{3}[\s.]?\d{3}\b/g,
    validate: (m) => {
      const digits = strip(m);
      return digits.length === 9 && luhnCheck(digits);
    },
  },
  {
    // NIR (15 chiffres avec clé) — séparateurs possibles
    type: "nir",
    regex: /\b[12][\s.]?\d{2}[\s.]?\d{2}[\s.]?(?:\d{2}|2[AB])[\s.]?\d{3}[\s.]?\d{3}[\s.]?\d{2}\b/g,
    validate: validateNir,
  },
  {
    // RG / numéro de rôle (format approx, droits civils) — ex "RG 23/01234"
    type: "rg_number",
    regex: /\bRG[\s.:]?\d{2}\/\d{4,5}\b/gi,
  },
  {
    // Téléphone FR : +33 ou 0 + 9 chiffres, séparateurs autorisés.
    // `\b` ne fonctionne pas avant `+` (non-word) → on utilise un look-behind
    // qui exige début de chaîne ou non-chiffre.
    type: "phone",
    // eslint-disable-next-line security/detect-unsafe-regex -- bounded {4}, lazy alternation
    regex: /(?<![\d\w])(?:(?:\+|00)33[\s.-]?(?:\(0\)[\s.-]?)?|0)[1-9](?:[\s.-]?\d{2}){4}\b/g,
  },
  {
    // Adresse postale FR — heuristique : "Nb [bis|ter] rue|avenue|boulevard|… <name>, <CP> <ville>"
    // Volontairement permissif (la précision sémantique passe par GLiNER).
    type: "address",
    regex:
      /\b\d{1,4}\s*(?:bis|ter)?,?\s+(?:rue|av(?:enue)?|bd|boulevard|imp(?:asse)?|allée|all(?:\.)?|place|chemin|route|rte|quai|cours)\s+[A-Za-zÀ-ÖØ-öø-ÿ'\-\s]{2,60},?\s+\d{5}\s+[A-Za-zÀ-ÖØ-öø-ÿ'\-\s]{2,40}\b/gi,
  },
];
