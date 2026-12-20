import type { NotificationItem } from "@/lib/api/notifications";
import { formatRelativeFr } from "@/lib/format-date-fr";

export interface NotificationsPanelProps {
  items: NotificationItem[];
  unread: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

function navigateTo(actionUrl: string | null): void {
  if (!actionUrl) return;
  // action_url is a hash route like "#/team" or "#/cases/<id>".
  window.location.hash = actionUrl.startsWith("#") ? actionUrl.slice(1) : actionUrl;
}

function severityDot(severity: string): string {
  if (severity === "critical") return "bg-red-500";
  if (severity === "warning") return "bg-amber-500";
  return "bg-muted-foreground";
}

export function NotificationsPanel({ items, unread, onMarkRead, onMarkAllRead }: NotificationsPanelProps) {
  const now = new Date();
  if (items.length === 0) {
    return (
      <div className="px-4 py-5 text-center">
        <p className="text-[13px] font-medium text-foreground">Aucune notification</p>
        <p className="mt-1 text-[12px] text-muted-foreground">Vous êtes à jour.</p>
      </div>
    );
  }
  return (
    <div className="flex max-h-[360px] flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <span className="text-[12px] font-medium text-foreground">Notifications</span>
        {unread > 0 && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground hover:text-foreground"
          >
            Tout marquer comme lu
          </button>
        )}
      </div>
      <ul className="overflow-y-auto">
        {items.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              onClick={() => { if (!n.read_at) onMarkRead(n.id); navigateTo(n.action_url); }}
              className="flex w-full items-start gap-2 px-3 py-2.5 text-left hover:bg-muted"
            >
              <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : severityDot(n.severity)}`} aria-hidden />
              <span className="min-w-0">
                <span className={`block line-clamp-2 text-[13px] ${n.read_at ? "text-muted-foreground" : "font-medium text-foreground"}`}>
                  {n.title}
                </span>
                {n.body && <span className="mt-0.5 block line-clamp-2 text-[12px] text-muted-foreground">{n.body}</span>}
                <span className="mt-0.5 block text-[11px] text-muted-foreground">{formatRelativeFr(n.created_at, now)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
