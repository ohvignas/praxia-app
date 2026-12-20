import { z } from "zod";

// Copie locale (zod seul) des énumérations du format v1 de @praxia/legal-server-index,
// pour que le contrat reste pur (aucune dépendance native). La parité sera testée côté legal-server-index (plan 4).

/** Date calendaire réelle `YYYY-MM-DD` (2020-02-30 refusée). */
export const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  });

export const IdentSchemeSchema = z.enum([
  "legiarti", "legitext", "kaliarti", "kalitext", "kalicont", "jorftext", "cetatext", "constext", "judilibre",
  "nor", "eli", "ecli", "pourvoi", "requete", "dc_qpc", "idcc", "acco", "celex", "cjue_affaire", "cedh_requete", "boi", "qe",
]);
export type IdentScheme = z.infer<typeof IdentSchemeSchema>;

export const DocTypeSchema = z.enum([
  "article", "texte", "decision", "convention", "accord", "reponse", "doctrine", "fiche", "bareme", "travaux",
  "decision_autorite", "jo",
]);
export const VersionStateSchema = z.enum([
  "vigueur", "vigueur_diff", "abroge_diff", "abroge", "modifie", "perime", "retire_du_global", "retire_du_pack",
  "withdrawn", "sans_objet",
]);
export const EdgeTypeSchema = z.enum([
  "vise", "cite", "applique", "modifie", "abroge", "codifie", "transpose", "attaque", "casse", "annule", "confirme",
  "rapproche",
]);

/** Strict : toute clé inconnue est refusée (aucun filtre par magistrat ou greffier, COJ L111-13 / CJA L10). */
export const ServerSearchFiltersSchema = z
  .object({
    blocks: z.array(z.string().max(200)).max(50).optional(),
    jurisdictions: z.array(z.string().max(200)).max(50).optional(),
    from: IsoDate.optional(),
    to: IsoDate.optional(),
    docTypes: z.array(DocTypeSchema).max(50).optional(),
    /** Date de référence (défaut : aujourd'hui) : version applicable, âge, « historique ». */
    refDate: IsoDate.optional(),
    /** Normes hors vigueur à `refDate` incluses (défaut : non). */
    includeHistorical: z.boolean().optional(),
  })
  .strict();
export type ServerSearchFilters = z.infer<typeof ServerSearchFiltersSchema>;
