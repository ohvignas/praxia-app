// Types & schémas Zod de l'endpoint clients (sélecteur client de la création de dossier).
import { z } from "zod";

export const ClientKindSchema = z.enum(["person", "company"]);

// SIRET : espaces tolérés à la saisie, normalisés en 9 (SIREN) ou 14 chiffres.
// Chaîne vide acceptée (champ non renseigné, comportement historique).
const SiretSchema = z
  .string()
  .transform((s) => s.replace(/\s/g, ""))
  .pipe(
    z.string().refine((v) => v === "" || /^\d+$/.test(v) && (v.length === 9 || v.length === 14), {
      message: "SIRET invalide (9 ou 14 chiffres)",
    }),
  );

export const ClientKycRiskSchema = z.enum(["faible", "normal", "eleve"]);

// Champ texte de la fiche d'identification : chaîne vide enregistrée comme null (effacement),
// absent = inchangé (le PATCH est partiel).
const kycText = (max: number) =>
  z
    .string()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v === null || v.trim() === "" ? null : v.trim()));

// Date réelle `YYYY-MM-DD` (le 31 février est refusé).
const KycDateSchema = z
  .string()
  .nullish()
  .transform((v, ctx) => {
    if (v === undefined) return undefined;
    if (v === null || v === "") return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
    if (!m || !d || d.toISOString().slice(0, 10) !== v) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Date invalide (AAAA-MM-JJ)" });
      return z.NEVER;
    }
    return v;
  });

const KycRiskInput = z
  .union([ClientKycRiskSchema, z.literal("")])
  .nullish()
  .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v));

export const ClientCreateRequest = z
  .object({
    name: z.string().min(1).max(255),
    kind: ClientKindSchema.optional(),
    contact: z.string().max(255).nullish(),
    phone: z.string().max(64).nullish(),
    email: z.string().email().max(255).nullish(),
    emails: z.array(z.string().email()).optional(),
    address_line: z.string().max(255).nullish(),
    postal_code: z.string().max(16).nullish(),
    city: z.string().max(128).nullish(),
    siret: SiretSchema.nullish(),
    notes: z.string().max(5000).nullish(),
  })
  .strict()
  .transform((input) => ({
    name: input.name,
    kind: input.kind ?? "person",
    contact: input.contact ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    emails: input.emails,
    address_line: input.address_line ?? null,
    postal_code: input.postal_code ?? null,
    city: input.city ?? null,
    siret: input.siret ?? null,
    notes: input.notes ?? null,
  }));
export type ClientCreateRequestBody = z.input<typeof ClientCreateRequest>;
export type ClientCreateRequest = z.output<typeof ClientCreateRequest>;

export interface ClientSummary {
  id: string;
  cabinet_id: string;
  name: string;
  kind?: "person" | "company";
  contact: string | null;
  phone?: string | null;
  emails?: string[];
  address_line?: string | null;
  postal_code?: string | null;
  city?: string | null;
  siret?: string | null;
  notes?: string | null;
  kyc_id_type?: string | null;
  kyc_id_reference?: string | null;
  kyc_verified_at?: string | null;
  kyc_verified_by?: string | null;
  kyc_beneficial_owner?: string | null;
  kyc_risk?: "faible" | "normal" | "eleve" | null;
  kyc_notes?: string | null;
  created_at: string;
}

export interface ClientDetailResponse {
  client: ClientSummary;
  affaires: Array<{
    id: string;
    reference: string;
    matter: string;
    workflow_status: string;
    created_at: string;
  }>;
}

export const ClientUpdateRequest = z
  .object({
    name: z.string().min(1).max(255).optional(),
    kind: ClientKindSchema.optional(),
    contact: z.string().max(255).nullish(),
    phone: z.string().max(64).nullish(),
    emails: z.array(z.string().email()).optional(),
    address_line: z.string().max(255).nullish(),
    postal_code: z.string().max(16).nullish(),
    city: z.string().max(128).nullish(),
    siret: SiretSchema.nullish(),
    notes: z.string().max(5000).nullish(),
    kyc_id_type: kycText(80),
    kyc_id_reference: kycText(120),
    kyc_verified_at: KycDateSchema,
    kyc_verified_by: kycText(120),
    kyc_beneficial_owner: kycText(300),
    kyc_risk: KycRiskInput,
    kyc_notes: kycText(2000),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (Object.keys(input).length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "at least one field required" });
    }
  });
export type ClientUpdateRequest = z.output<typeof ClientUpdateRequest>;

export interface ClientListResponse {
  data: ClientSummary[];
}
