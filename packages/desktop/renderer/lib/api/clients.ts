import { apiFetch } from "./client";

export type ClientKind = "person" | "company";
export type ClientKycRisk = "faible" | "normal" | "eleve";

export interface ClientDto {
  id: string;
  cabinet_id: string;
  name: string;
  kind: ClientKind;
  /** Personne de contact ou représentant. */
  contact: string | null;
  phone: string | null;
  emails: string[];
  address_line: string | null;
  postal_code: string | null;
  city: string | null;
  siret: string | null;
  notes: string | null;
  /** Fiche d'identification : pièce vérifiée, vérification, bénéficiaire effectif (personne morale), risque. */
  kyc_id_type: string | null;
  kyc_id_reference: string | null;
  /** Jour de vérification `YYYY-MM-DD` ; non nul = identité vérifiée. */
  kyc_verified_at: string | null;
  kyc_verified_by: string | null;
  kyc_beneficial_owner: string | null;
  kyc_risk: ClientKycRisk | null;
  kyc_notes: string | null;
  created_at: string;
}

export interface ClientAffaireDto {
  id: string;
  reference: string;
  matter: string;
  workflow_status: "intake" | "active" | "waiting" | "hearing" | "closed";
  created_at: string;
}

export interface ClientsListResponse {
  data: readonly ClientDto[];
}

export interface ClientDetailResponse {
  client: ClientDto;
  affaires: readonly ClientAffaireDto[];
}

export async function listClients(): Promise<ClientsListResponse> {
  return apiFetch<ClientsListResponse>("/v1/clients");
}

export interface CreateClientInput {
  name: string;
  kind?: ClientKind;
  contact?: string | null;
  phone?: string | null;
  email?: string | null;
  address_line?: string | null;
  postal_code?: string | null;
  city?: string | null;
  siret?: string | null;
  notes?: string | null;
}

export async function createClient(input: CreateClientInput): Promise<ClientDto> {
  return apiFetch<ClientDto>("/v1/clients", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getClient(id: string): Promise<ClientDetailResponse> {
  return apiFetch<ClientDetailResponse>(`/v1/clients/${id}`);
}

export type ClientUpdateInput = {
  name?: string;
  kind?: ClientKind;
  contact?: string | null;
  phone?: string | null;
  emails?: string[];
  address_line?: string | null;
  postal_code?: string | null;
  city?: string | null;
  siret?: string | null;
  notes?: string | null;
  /** Chaîne vide = effacer le champ (enregistré comme null côté serveur). */
  kyc_id_type?: string | null;
  kyc_id_reference?: string | null;
  kyc_verified_at?: string | null;
  kyc_verified_by?: string | null;
  kyc_beneficial_owner?: string | null;
  kyc_risk?: ClientKycRisk | null;
  kyc_notes?: string | null;
};

export async function updateClient(id: string, patch: ClientUpdateInput): Promise<ClientDto> {
  return apiFetch<ClientDto>(`/v1/clients/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}
