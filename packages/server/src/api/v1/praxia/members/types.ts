import { z } from "zod";

export const MemberRoleSchema = z.enum(["admin", "lawyer", "assistant"]);
export const SeatStatusSchema = z.enum(["active", "invited", "suspended"]);

export const MemberCreateRequest = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  role: MemberRoleSchema.default("lawyer"),
});
export type MemberCreateRequestBody = z.input<typeof MemberCreateRequest>;

export interface MemberSummary {
  id: string;
  cabinet_id: string;
  name: string;
  email: string;
  role: z.infer<typeof MemberRoleSchema>;
  seat_status: z.infer<typeof SeatStatusSchema>;
  created_at: string;
}

export interface MemberListResponse {
  data: MemberSummary[];
}
