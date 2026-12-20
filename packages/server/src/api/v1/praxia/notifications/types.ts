export interface NotificationDto {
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
  data: NotificationDto[];
  unread: number;
}
