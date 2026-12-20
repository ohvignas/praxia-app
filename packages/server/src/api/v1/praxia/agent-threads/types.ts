import { z } from "zod";

/** Corps POST /v1/agent/threads. `id` fourni par le client (assistant-ui) ; `caseId` optionnel (dossier). */
export const ThreadCreateRequest = z.object({
  id: z.string().trim().min(1).max(200),
  caseId: z.string().trim().min(1).max(200).optional(),
});
export type ThreadCreateRequestBody = z.input<typeof ThreadCreateRequest>;

/** Corps PATCH /v1/agent/threads/:id. Tous les champs optionnels (au moins un attendu côté usage). */
export const ThreadUpdateRequest = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  status: z.enum(["regular", "archived"]).optional(),
  pinned: z.boolean().optional(),
});
export type ThreadUpdateRequestBody = z.input<typeof ThreadUpdateRequest>;

/** Corps POST /v1/agent/threads/:id/messages. `content` = JSON sérialisé du message (string). */
export const ThreadMessageAppendRequest = z.object({
  id: z.string().trim().min(1).max(200),
  parent_id: z.string().trim().min(1).max(200).nullable(),
  format: z.string().trim().min(1).max(100),
  content: z.string(),
});
export type ThreadMessageAppendRequestBody = z.input<typeof ThreadMessageAppendRequest>;

/** Corps POST /v1/agent/threads/:id/messages/:messageId/feedback. `null` = effacer le feedback. */
export const ThreadMessageFeedbackRequest = z.object({
  feedback: z.enum(["positive", "negative"]).nullable(),
});
export type ThreadMessageFeedbackRequestBody = z.input<typeof ThreadMessageFeedbackRequest>;

/** Vue exposée d'un fil (case_id non exposé : le scope est porté par la route/query). */
export interface ThreadView {
  id: string;
  title: string;
  status: "regular" | "archived";
  pinned: boolean;
  updated_at: string;
}

export interface ThreadListResponse {
  data: ThreadView[];
}

/** Message tel qu'exposé au client (sans created_at : l'ordre est garanti par la route). */
export interface ThreadMessageView {
  id: string;
  parent_id: string | null;
  format: string;
  content: string;
  feedback: "positive" | "negative" | null;
}

export interface ThreadMessageListResponse {
  data: ThreadMessageView[];
}
