import { z } from "zod";

export const MessageCreateRequest = z.object({
  body: z.string().trim().min(1).max(4000),
  case_id: z.string().trim().min(1).max(120).nullish(),
});
export type MessageCreateRequestBody = z.input<typeof MessageCreateRequest>;

export interface MessageSummary {
  id: string;
  cabinet_id: string;
  author_name: string;
  body: string;
  case_id: string | null;
  read: boolean;
  created_at: string;
}

export interface MessageListResponse {
  data: MessageSummary[];
}
