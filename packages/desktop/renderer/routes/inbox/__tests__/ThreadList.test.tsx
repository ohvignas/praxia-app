import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

afterEach(() => cleanup());
import { ThreadList } from "../ThreadList";
import type { MailThreadDto } from "@/lib/api/mail";

const threads: MailThreadDto[] = [
  { id: "1", subject: "RE : Mémoire", snippet: "Maître…", last_message_at: "2026-05-30T10:14:00.000Z", unread: true, has_attachments: true, case_id: null, from_name: "Me Berger", from_addr: "a@x.fr" },
];

// Props de recherche neutres (recherche inactive) pour les tests de liste.
const searchProps = {
  searchQ: "",
  onSearchQChange: () => {},
  searchUnread: false,
  onToggleUnread: () => {},
  searchAllAccounts: false,
  onToggleAllAccounts: () => {},
  searching: false,
};

describe("ThreadList", () => {
  it("affiche le sujet et émet onSelect au clic", () => {
    const onSelect = vi.fn();
    render(<ThreadList threads={threads} loading={false} error={null} selectedId={null} onSelect={onSelect} {...searchProps} />);
    expect(screen.getByText("RE : Mémoire")).toBeTruthy();
    fireEvent.click(screen.getByText("RE : Mémoire"));
    expect(onSelect).toHaveBeenCalledWith("1");
  });
  it("skeleton en loading, message d'erreur sinon", () => {
    const { rerender } = render(<ThreadList threads={[]} loading error={null} selectedId={null} onSelect={() => {}} {...searchProps} />);
    expect(screen.getByTestId("threadlist-skeleton")).toBeTruthy();
    rerender(<ThreadList threads={[]} loading={false} error={new Error("down")} selectedId={null} onSelect={() => {}} {...searchProps} />);
    expect(screen.getByText(/injoignable|impossible|erreur/i)).toBeTruthy();
  });
  it("« Non lus » toujours visible ; « Tous les comptes » seulement en recherche", () => {
    const onToggleUnread = vi.fn();
    const { rerender } = render(<ThreadList threads={threads} loading={false} error={null} selectedId={null} onSelect={() => {}} {...searchProps} onToggleUnread={onToggleUnread} />);
    // Hors recherche : Non lus cliquable, Tous les comptes absent.
    fireEvent.click(screen.getByRole("button", { name: /non lus/i }));
    expect(onToggleUnread).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /tous les comptes/i })).toBeNull();
    rerender(<ThreadList threads={[]} loading={false} error={null} selectedId={null} onSelect={() => {}} {...searchProps} searchQ="qualiopi" onToggleUnread={onToggleUnread} />);
    expect(screen.getByRole("button", { name: /tous les comptes/i })).toBeTruthy();
    // État vide spécifique à la recherche.
    expect(screen.getByText(/aucun résultat pour “qualiopi”/i)).toBeTruthy();
  });
});
