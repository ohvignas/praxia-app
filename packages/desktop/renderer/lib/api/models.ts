import { apiFetch } from "./client";

export interface ModelDto {
  id: string;
  object: "model";
  created: number;
  owned_by: string;
}

export interface ModelsListResponse {
  object: "list";
  data: ModelDto[];
}

/** Lists the locally installed AI models (Ollama) exposed by the backend. */
export async function listModels(): Promise<ModelsListResponse> {
  return apiFetch<ModelsListResponse>("/v1/models");
}
