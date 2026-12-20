import { z } from "zod";

export const CabinetUpdateRequest = z.object({
  name: z.string().trim().min(1).max(200),
  jurisdiction_id: z.string().trim().max(40).nullable().default(null),
});
export type CabinetUpdateRequestBody = z.input<typeof CabinetUpdateRequest>;

export interface CabinetView {
  id: string;
  name: string;
  jurisdiction_id: string | null;
  created_at: string;
}
