import { z } from "zod";

export const TaskCreateRequest = z.object({
  title: z.string().trim().min(1).max(500),
});
export type TaskCreateRequestBody = z.input<typeof TaskCreateRequest>;

export const TaskUpdateRequest = z.object({
  done: z.boolean(),
});
export type TaskUpdateRequestBody = z.input<typeof TaskUpdateRequest>;

export interface TaskSummary {
  id: string;
  cabinet_id: string;
  case_id: string;
  title: string;
  done: boolean;
  created_at: string;
}

export interface TaskListResponse {
  data: TaskSummary[];
}
