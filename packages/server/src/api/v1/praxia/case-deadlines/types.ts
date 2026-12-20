import { z } from "zod";

export const DEADLINE_KINDS = ["audience", "echeance", "rdv"] as const;
export type DeadlineKind = (typeof DEADLINE_KINDS)[number];

/** Date calendaire réelle `YYYY-MM-DD` (rejette 2026-13-45 et 2026-02-30). */
export function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Longueur maximale de l'extrait de pièce conservé avec une échéance. */
export const DEADLINE_EXCERPT_MAX = 500;

const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "due_date must be an ISO date string (YYYY-MM-DD)")
  .refine(isRealIsoDate, "date inexistante");

export const DeadlineCreateRequest = z
  .object({
    label: z.string().trim().min(1).max(255),
    due_date: IsoDate,
    kind: z.enum(DEADLINE_KINDS).optional(),
    /** Pièce et extrait d'où vient une échéance proposée depuis les pièces (les deux, ou aucun). */
    source_document_id: z
      .string()
      .regex(/^[a-z0-9][a-z0-9_-]{1,127}$/i, "identifiant de pièce invalide")
      .optional(),
    source_excerpt: z.string().trim().min(1).max(DEADLINE_EXCERPT_MAX).optional(),
  })
  .refine((v) => (v.source_document_id === undefined) === (v.source_excerpt === undefined), {
    message: "source_document_id et source_excerpt vont ensemble",
  });
export type DeadlineCreateRequestBody = z.input<typeof DeadlineCreateRequest>;

export const DeadlineUpdateRequest = z
  .object({
    label: z.string().trim().min(1).max(255).optional(),
    due_date: IsoDate.optional(),
    kind: z.enum(DEADLINE_KINDS).optional(),
    done: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "aucun champ à modifier");

export const DEADLINE_RANGE_MAX_DAYS = 366;

export const DeadlineRangeQuery = z
  .object({
    from: z.string().refine(isRealIsoDate, "from doit être une date YYYY-MM-DD valide"),
    to: z.string().refine(isRealIsoDate, "to doit être une date YYYY-MM-DD valide"),
  })
  .superRefine((v, ctx) => {
    if (!isRealIsoDate(v.from) || !isRealIsoDate(v.to)) return;
    if (v.from > v.to) ctx.addIssue({ code: "custom", message: "from doit précéder to" });
    else {
      const days = (Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`)) / 86_400_000;
      if (days > DEADLINE_RANGE_MAX_DAYS) ctx.addIssue({ code: "custom", message: "plage limitée à 366 jours" });
    }
  });

/** `before` : jour local `YYYY-MM-DD` (exclu) ; en pratique, aujourd'hui. */
export const DeadlineOverdueQuery = z.object({
  before: z.string().refine(isRealIsoDate, "before doit être une date YYYY-MM-DD valide"),
});

export interface DeadlineSummary {
  id: string;
  cabinet_id: string;
  case_id: string;
  label: string;
  due_date: string;
  created_at: string;
  kind: DeadlineKind;
  source_document_id: string | null;
  source_excerpt: string | null;
  done_at: string | null;
}

/** Échéance de l'agenda : porte la référence, le client et la clôture éventuelle de l'affaire. */
export interface AgendaDeadline extends DeadlineSummary {
  case_reference: string;
  client_name: string;
  /** Affaire clôturée : ses délais restent affichés, avec la mention « affaire clôturée ». */
  case_closed_at: string | null;
}

export interface DeadlineListResponse {
  data: DeadlineSummary[];
}

export interface AgendaDeadlineListResponse {
  data: AgendaDeadline[];
}

/** Échéance proposée depuis une pièce : son extrait a été retrouvé dans la pièce, rien n'est enregistré. */
export interface DeadlineSuggestion {
  date: string;
  kind: DeadlineKind;
  label: string;
  documentId: string;
  documentName: string;
  excerpt: string;
}

export interface DeadlineSuggestResponse {
  data: DeadlineSuggestion[];
}
