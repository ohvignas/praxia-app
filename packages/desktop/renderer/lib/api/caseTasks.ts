import { apiFetch } from "./client";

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

export function listTasks(caseId: string): Promise<TaskListResponse> {
  return apiFetch<TaskListResponse>(`/v1/cases/${caseId}/tasks`);
}

export function createTask(caseId: string, title: string): Promise<TaskSummary> {
  return apiFetch<TaskSummary>(`/v1/cases/${caseId}/tasks`, {
    method: "POST",
    body: JSON.stringify({ title }),
  });
}

export function setTaskDone(caseId: string, taskId: string, done: boolean): Promise<TaskSummary> {
  return apiFetch<TaskSummary>(`/v1/cases/${caseId}/tasks/${taskId}`, {
    method: "PATCH",
    body: JSON.stringify({ done }),
  });
}

export function deleteTask(caseId: string, taskId: string): Promise<void> {
  return apiFetch<void>(`/v1/cases/${caseId}/tasks/${taskId}`, {
    method: "DELETE",
  });
}
