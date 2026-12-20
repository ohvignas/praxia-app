import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { NotificationsPanel } from "../NotificationsPanel";

afterEach(() => cleanup());

const item = (over = {}) => ({ id: "a", type: "agent_result", severity: "info", title: "Run terminé", body: "ok", action_url: null, read_at: null, created_at: "2026-06-13T10:00:00.000Z", ...over });

describe("NotificationsPanel", () => {
  it("shows the honest empty state when there are no items", () => {
    const { getByText } = render(<NotificationsPanel items={[]} unread={0} onMarkRead={vi.fn()} onMarkAllRead={vi.fn()} />);
    expect(getByText(/Aucune notification/i)).toBeTruthy();
    expect(getByText(/Vous êtes à jour/i)).toBeTruthy();
  });

  it("renders items and calls onMarkRead when an unread row is clicked", () => {
    const onMarkRead = vi.fn();
    const { getByText } = render(<NotificationsPanel items={[item()]} unread={1} onMarkRead={onMarkRead} onMarkAllRead={vi.fn()} />);
    fireEvent.click(getByText("Run terminé"));
    expect(onMarkRead).toHaveBeenCalledWith("a");
  });

  it("does NOT call onMarkRead when an already-read row is clicked", () => {
    const onMarkRead = vi.fn();
    const { getByText } = render(<NotificationsPanel items={[item({ read_at: "2026-06-13T00:00:00.000Z" })]} unread={0} onMarkRead={onMarkRead} onMarkAllRead={vi.fn()} />);
    fireEvent.click(getByText("Run terminé"));
    expect(onMarkRead).not.toHaveBeenCalled();
  });

  it("shows a 'Tout marquer comme lu' action when there are unread items", () => {
    const onMarkAllRead = vi.fn();
    const { getByText } = render(<NotificationsPanel items={[item()]} unread={1} onMarkRead={vi.fn()} onMarkAllRead={onMarkAllRead} />);
    fireEvent.click(getByText(/Tout marquer comme lu/i));
    expect(onMarkAllRead).toHaveBeenCalled();
  });

  it("n'affiche pas de titre tronqué (retour à la ligne) et montre l'ancienneté en français", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-13T11:00:00.000Z"));
    try {
      const title = "Une très longue convention d'honoraires signée est prête";
      const { getByText } = render(
        <NotificationsPanel items={[item({ title, body: "Affaire AFF-1 · l'assistant peut maintenant la lire." })]} unread={1} onMarkRead={vi.fn()} onMarkAllRead={vi.fn()} />,
      );
      const titleEl = getByText(title);
      expect(titleEl.className).toContain("line-clamp-2");
      expect(titleEl.className).not.toContain("truncate");
      expect(getByText("il y a 1 h")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
