import { z } from "zod";

export const ProfileUpdateRequest = z.object({
  display_name: z.string().trim().max(160).default(""),
  barreau: z.string().trim().max(160).default(""),
  toque: z.string().trim().max(60).default(""),
  specialties: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  phone: z.string().trim().max(40).default(""),
  email: z.string().trim().max(200).default(""),
});
export type ProfileUpdateRequestBody = z.input<typeof ProfileUpdateRequest>;

export interface ProfileView {
  display_name: string;
  barreau: string;
  toque: string;
  specialties: string[];
  phone: string;
  email: string;
  updated_at: string | null;
}
