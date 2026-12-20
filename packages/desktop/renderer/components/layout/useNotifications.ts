import { useCallback, useEffect, useRef, useState } from "react";
import {
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  type NotificationItem,
} from "@/lib/api/notifications";

interface NativeBridge {
  notifyNative?: (p: { title: string; body: string }) => Promise<{ ok: boolean }>;
}

const POLL_MS = 30_000;

export interface UseNotificationsResult {
  items: NotificationItem[];
  unread: number;
  reload: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

export function useNotifications(): UseNotificationsResult {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  // null until the first successful load, so the initial backlog never triggers toasts.
  const seen = useRef<Set<string> | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await listNotifications();
      setItems(res.data);
      setUnread(res.unread);
      const bridge = (globalThis as unknown as { praxia?: NativeBridge }).praxia;
      if (seen.current === null) {
        seen.current = new Set(res.data.map((n) => n.id));
      } else {
        for (const n of res.data) {
          if (!seen.current.has(n.id)) {
            seen.current.add(n.id);
            if (!n.read_at) void bridge?.notifyNative?.({ title: n.title, body: n.body });
          }
        }
      }
    } catch {
      /* silencieux : pas de backend (pnpm dev web) ou hors-ligne ; re-sync au prochain poll */
    }
  }, []);

  useEffect(() => {
    void reload();
    const t = setInterval(() => void reload(), POLL_MS);
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [reload]);

  const markRead = useCallback(async (id: string) => {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)));
    setUnread((u) => Math.max(0, u - 1));
    try {
      await markNotificationRead(id);
    } catch {
      /* re-sync au prochain poll */
    }
  }, []);

  const markAllRead = useCallback(async () => {
    setItems((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: new Date().toISOString() })));
    setUnread(0);
    try {
      await markAllNotificationsRead();
    } catch {
      /* re-sync au prochain poll */
    }
  }, []);

  return { items, unread, reload, markRead, markAllRead };
}
