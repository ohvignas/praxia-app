import { apiFetch } from "./client";

// Mirrors packages/server/src/api/v1/praxia/conflicts/types.ts → ConflictHit.
export interface ConflictHit {
  kind: "client" | "partie_adverse" | "avocat_adverse" | "piece";
  label: string;
  caseId: string | null;
  caseReference: string | null;
  /** Client du cabinet trouvé (`kind: "client"`) : distingue deux clients homonymes. */
  clientId?: string | null;
}

export type ConflictRole = "client" | "adverse";

/** `signal` coupe la requête (délai dépassé, saisie modifiée, dialogue fermé). */
export async function checkConflicts(name: string, role: ConflictRole, clientId?: string, signal?: AbortSignal): Promise<ConflictHit[]> {
  const params = new URLSearchParams({ name, role, ...(clientId ? { clientId } : {}) });
  const res = await apiFetch<{ data: ConflictHit[] }>(`/v1/conflicts/check?${params}`, signal ? { signal } : undefined);
  return res.data;
}
