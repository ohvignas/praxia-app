import { z } from "zod";
import { IdentSchemeSchema, type IdentScheme } from "./legal-enums.js";

// Règles de forme copiées de @praxia/legal-server-index (ident/normalize.ts) ; parité testée côté legal-server-index (plan 4).
const DILA_PREFIX: Partial<Record<IdentScheme, string>> = {
  legiarti: "LEGIARTI",
  legitext: "LEGITEXT",
  kaliarti: "KALIARTI",
  kalitext: "KALITEXT",
  kalicont: "KALICONT",
  jorftext: "JORFTEXT",
  cetatext: "CETATEXT",
  constext: "CONSTEXT",
};

const DILA_RE = /^(?:LEGIARTI|LEGITEXT|KALIARTI|KALITEXT|KALICONT|JORFTEXT|CETATEXT|CONSTEXT)\d{12}$/;
// Code de juridiction ECLI français : un préfixe connu (liste explicite) suivi de 0 à 6 lettres
// majuscules (CECHR, CESSR, CAAPA, TAMRS...), 10 caracteres au plus. Pas de nom libre.
const ECLI_COURT_PREFIXES = "CCASS|CE|CC|CAA|CA|TA|TC|TJ|TGI|CPH|TCOM|TI";
// La fin de l'identifiant porte au moins un chiffre (refuse ECLI:FR:CCASS:2020:DUPONT).
const ECLI_RE = new RegExp(
  `^ECLI:FR:(?=[A-Z]{2,10}:)(?:${ECLI_COURT_PREFIXES})[A-Z]{0,6}:\\d{4}:(?=[A-Z.]*\\d)[A-Z0-9.]+$`,
);
const POURVOI_RE = /^\d{2}-?\d{2}\.?\d{3}$/;
const NOR_RE = /^[A-Z]{4}\d{7}[A-Z]$/;
const IDCC_RE = /^\d{1,4}$/;
const REQUETE_RE = /^\d{5,7}$/;
const DC_QPC_RE = /^\d{4}-\d{1,4}-?(DC|QPC|LP|LOM|FNR|ELEC|L|I|D)$/;
// eslint-disable-next-line security/detect-unsafe-regex -- répétitions bornées, sans quantificateur imbriqué non borné
const CELEX_RE = /^[0-9CE]\d{4}[A-Z]{1,2}\d{4}(?:\(\d{1,3}\))?$/;
const CJUE_RE = /^[CT]-?\d{1,4}\/\d{2}$/;
// ELI : /eli/<type en minuscules>/<année à 4 chiffres>/... (refuse /eli/jean.dupont).
// eslint-disable-next-line security/detect-unsafe-regex -- un seul quantificateur non borné, sur un groupe optionnel non répété
const ELI_RE = /^https:\/\/www\.legifrance\.gouv\.fr\/eli\/[a-z]+\/\d{4}(?:\/\S*)?$/;
// Risque résiduel connu (contrôle de FORME, pas de lexique) : un nom en segments alphabétiques peut passer
// pour un BOI (BOI-JEAN-DUPONT-20200101), et un acco/qe à majorité de chiffres (Dupont123456) aussi.
// eslint-disable-next-line security/detect-unsafe-regex -- répétitions bornées, sans quantificateur imbriqué non borné
const BOI_RE = /^BOI(?:-[A-Z0-9]{1,12}){1,9}-\d{8}$/;
// Schémas sans règle côté serveur (règles propres au contrat).
const JUDILIBRE_RE = /^[a-f0-9]{24}$/;
const CEDH_RE = /^\d{1,6}\/\d{2}$/;

const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9:./-]{0,63}$/;
const PRINTABLE_ASCII_RE = /^[\x21-\x7E]+$/;

/** Les chiffres doivent représenter au moins la moitié des caractères alphanumériques (refuse les noms). */
function mostlyDigits(value: string): boolean {
  const alnum = value.replace(/[^A-Za-z0-9]/g, "").length;
  const digits = value.replace(/\D/g, "").length;
  return digits > 0 && digits * 2 >= alnum;
}

/** Vrai si `value` a la forme d'un identifiant officiel du schéma (mêmes variantes brutes que `normalizeIdent`). */
export function isOfficialIdent(scheme: IdentScheme, value: string): boolean {
  // Avant toute normalisation : ASCII imprimable sans espace (refuse homoglyphes type « ı » et espaces).
  if (!PRINTABLE_ASCII_RE.test(value)) return false;
  const upper = value.toUpperCase();
  const dilaPrefix = DILA_PREFIX[scheme];
  if (dilaPrefix !== undefined) return DILA_RE.test(upper) && upper.startsWith(dilaPrefix);
  switch (scheme) {
    case "ecli":
      return ECLI_RE.test(upper);
    case "pourvoi":
      return POURVOI_RE.test(value);
    case "nor":
      return NOR_RE.test(upper);
    case "idcc":
      return IDCC_RE.test(value);
    case "requete":
      return REQUETE_RE.test(value);
    case "dc_qpc":
      return DC_QPC_RE.test(upper);
    case "celex":
      return CELEX_RE.test(upper);
    case "cjue_affaire":
      return CJUE_RE.test(upper);
    case "eli":
      return ELI_RE.test(value);
    case "boi":
      return BOI_RE.test(upper);
    case "judilibre":
      return JUDILIBRE_RE.test(value);
    case "cedh_requete":
      return CEDH_RE.test(value);
    case "acco":
    case "qe":
      return TOKEN_RE.test(value) && mostlyDigits(value);
    default:
      return false;
  }
}

/** Identifiant `{scheme, value}` dont la valeur est un identifiant officiel (message sans écho de la valeur). */
export const OfficialIdentRef = z
  .object({ scheme: IdentSchemeSchema, value: z.string().min(1).max(200) })
  .strict()
  .superRefine((ref, ctx) => {
    if (!isOfficialIdent(ref.scheme, ref.value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["value"], message: "invalid_official_identifier" });
    }
  });

// Clé opaque du serveur : `<source>:<queue>` (legi:LEGIARTI…, legi:LEGITEXT…/L1234-5, kali:, constit:, jade:,
// judilibre:, ecli:ECLI:FR:…). Les préfixes de source évoluent (plan 5) : on borne la forme, pas la liste.
// Contrôle de forme : ASCII imprimable sans espace, au moins un chiffre dans la queue (refuse les noms).
const KEY_RE = /^[a-z][a-z0-9_]{1,23}:[A-Za-z0-9:./_-]{1,170}$/;

/** Clé d'œuvre ou de version émise par le serveur (opaque pour le client). */
export const WorkOrVersionKey = z
  .string()
  .min(1)
  .max(200)
  .superRefine((key, ctx) => {
    if (!KEY_RE.test(key) || !/\d/.test(key.slice(key.indexOf(":") + 1))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid_key" });
    }
  });
