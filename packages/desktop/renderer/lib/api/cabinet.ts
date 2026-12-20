import { apiFetch } from "./client";

export interface CabinetDto {
  id: string;
  name: string;
  jurisdiction_id: string | null;
  created_at: string;
}

export async function getCabinet(): Promise<CabinetDto> {
  return apiFetch<CabinetDto>("/v1/cabinet");
}

export async function updateCabinet(input: {
  name: string;
  jurisdiction_id: string | null;
}): Promise<CabinetDto> {
  return apiFetch<CabinetDto>("/v1/cabinet", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}
