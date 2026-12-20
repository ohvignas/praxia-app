import { apiFetch } from "./client";

export interface ProfileDto {
  display_name: string;
  barreau: string;
  toque: string;
  specialties: string[];
  phone: string;
  email: string;
  updated_at: string | null;
}

export async function getProfile(): Promise<ProfileDto> {
  return apiFetch<ProfileDto>("/v1/profile");
}

export async function updateProfile(input: {
  display_name: string;
  barreau: string;
  toque: string;
  specialties: string[];
  phone: string;
  email: string;
}): Promise<ProfileDto> {
  return apiFetch<ProfileDto>("/v1/profile", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}
