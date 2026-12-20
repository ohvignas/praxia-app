import { apiFetch } from "./client";

export interface NotificationItem {
  id: string;
  type: string;
  severity: string;
  title: string;
  body: string;
  action_url: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationListResponse {
  data: NotificationItem[];
  unread: number;
}

export function listNotifications(): Promise<NotificationListResponse> {
  return apiFetch<NotificationListResponse>("/v1/notifications");
}

export function markNotificationRead(id: string): Promise<{ read: boolean }> {
  return apiFetch<{ read: boolean }>(`/v1/notifications/${id}/read`, { method: "POST" });
}

export function markAllNotificationsRead(): Promise<{ read: number }> {
  return apiFetch<{ read: number }>("/v1/notifications/read-all", { method: "POST" });
}

/** Persiste dans la cloche une MAJ de la base juridique (détectée côté Electron main). */
export function reportLegalPackUpdate(targetVersion: string): Promise<{ created: boolean }> {
  return apiFetch<{ created: boolean }>("/v1/notifications/legal-pack", {
    method: "POST",
    body: JSON.stringify({ targetVersion }),
  });
}
