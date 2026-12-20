import { apiFetch } from "./client";

export type TemplateKind = "courrier" | "acte" | "convention";

export const TEMPLATE_KIND_LABELS: Record<TemplateKind, string> = {
  courrier: "Courrier",
  acte: "Acte",
  convention: "Convention",
};

export const TEMPLATE_KINDS: readonly TemplateKind[] = ["courrier", "acte", "convention"];

/** Champs que le serveur remplit depuis l'affaire, avec le libellé affiché à l'avocat. */
export const TEMPLATE_FIELD_LABELS: Record<string, string> = {
  date_du_jour: "Date du jour",
  "cabinet.nom": "Nom du cabinet",
  "client.nom": "Nom du client",
  "client.adresse": "Adresse du client",
  "affaire.reference": "Référence de l'affaire",
  "affaire.objet": "Objet de l'affaire",
  "affaire.juridiction": "Juridiction",
  partie_adverse: "Partie adverse",
  avocat_adverse: "Avocat adverse",
  "honoraires.mode": "Mode d'honoraires",
  "honoraires.taux_horaire": "Taux horaire",
  "honoraires.forfait": "Forfait",
  "honoraires.resultat": "Honoraire de résultat",
};

export const TEMPLATE_NAME_MAX = 120;
export const TEMPLATE_BODY_MAX = 50_000;

export interface DocumentTemplate {
  id: string;
  name: string;
  kind: TemplateKind;
  body: string;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

export interface TemplateInput {
  name: string;
  kind: TemplateKind;
  body: string;
}

export interface TemplateFill {
  text: string;
  /** Noms techniques des champs restés vides (clés de TEMPLATE_FIELD_LABELS). */
  missing: string[];
}

export function listTemplates(): Promise<{ data: DocumentTemplate[] }> {
  return apiFetch<{ data: DocumentTemplate[] }>("/v1/templates");
}

export function createTemplate(input: TemplateInput): Promise<DocumentTemplate> {
  return apiFetch<DocumentTemplate>("/v1/templates", { method: "POST", body: JSON.stringify(input) });
}

export function updateTemplate(id: string, patch: Partial<TemplateInput>): Promise<DocumentTemplate> {
  return apiFetch<DocumentTemplate>(`/v1/templates/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function deleteTemplate(id: string): Promise<{ deleted: boolean }> {
  return apiFetch<{ deleted: boolean }>(`/v1/templates/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Texte du modèle rempli avec les informations de l'affaire. */
export function fillTemplate(caseId: string, templateId: string): Promise<TemplateFill> {
  return apiFetch<TemplateFill>(
    `/v1/cases/${encodeURIComponent(caseId)}/templates/${encodeURIComponent(templateId)}/fill`,
  );
}
