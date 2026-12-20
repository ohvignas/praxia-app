import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { InboxRoute } from "../InboxRoute";
import * as api from "@/lib/api/mail";

afterEach(() => cleanup());
const renderRouted = () => render(<MemoryRouter><InboxRoute /></MemoryRouter>);

describe("InboxRoute", () => {
  it("état 'aucun compte' → lien Connecter vers /settings/connected", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [] });
    renderRouted();
    await waitFor(() => {
      const link = screen.getByRole("link", { name: /connecter un compte/i });
      expect(link.getAttribute("href")).toContain("/settings/connected");
    });
  });
  it("avec un compte → rend les 3 panneaux (dossier inbox visible)", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [{ id: "a1", provider: "imap", email: "h@b.fr", display_name: null, status: "connected" }] });
    vi.spyOn(api, "listFolders").mockResolvedValue({ data: [{ id: "f1", remote_id: "INBOX", name: "Boîte de réception", role: "inbox", unread_count: 2, message_count: 3 }] });
    vi.spyOn(api, "listThreads").mockResolvedValue({ data: [] });
    renderRouted();
    await waitFor(() => expect(screen.getAllByText(/boîte de réception/i).length).toBeGreaterThan(0));
  });
  it("changement de compte → re-sélectionne la boîte de réception du nouveau compte", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({
      data: [
        { id: "a1", provider: "imap", email: "un@b.fr", display_name: null, status: "connected" },
        { id: "a2", provider: "gmail", email: "deux@b.fr", display_name: null, status: "connected" },
      ],
    });
    vi.spyOn(api, "listFolders").mockImplementation((accountId) =>
      Promise.resolve({
        data: accountId === "a1"
          ? [{ id: "f1", remote_id: "INBOX", name: "Boîte de réception", role: "inbox", unread_count: 0, message_count: 1 }]
          : [{ id: "f2", remote_id: "INBOX", name: "Boîte de réception", role: "inbox", unread_count: 0, message_count: 1 }],
      }),
    );
    const listThreads = vi.spyOn(api, "listThreads").mockResolvedValue({ data: [] });
    renderRouted();
    await waitFor(() => expect(listThreads).toHaveBeenCalledWith("a1", "f1"));
    fireEvent.click(screen.getByRole("button", { name: /deux@b\.fr/i }));
    // L'inbox du compte 2 doit être sélectionnée (pas un dossier orphelin du compte 1).
    await waitFor(() => expect(listThreads).toHaveBeenCalledWith("a2", "f2"));
  });
  it("inbox vide → reste le dossier par défaut (comme tout client email)", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [{ id: "a1", provider: "microsoft", email: "m@b.fr", display_name: null, status: "connected" }] });
    vi.spyOn(api, "listFolders").mockResolvedValue({
      data: [
        { id: "f-inbox", remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0, message_count: 0 },
        { id: "f-sent", remote_id: "SENT", name: "Sent Items", role: "sent", unread_count: 0, message_count: 4 },
      ],
    });
    const listThreads = vi.spyOn(api, "listThreads").mockResolvedValue({ data: [] });
    renderRouted();
    await waitFor(() => expect(listThreads).toHaveBeenCalledWith("a1", "f-inbox"));
  });
  it("ouvre automatiquement la conversation la plus récente sans clic", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [{ id: "a1", provider: "imap", email: "h@b.fr", display_name: null, status: "connected" }] });
    vi.spyOn(api, "listFolders").mockResolvedValue({ data: [{ id: "f1", remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 1, message_count: 2 }] });
    vi.spyOn(api, "listThreads").mockResolvedValue({
      data: [
        { id: "t-recent", subject: "Le plus récent", snippet: null, last_message_at: "2026-06-11T10:00:00.000Z", unread: true, has_attachments: false, case_id: null, from_name: null, from_addr: "a@b.fr" },
        { id: "t-old", subject: "Plus ancien", snippet: null, last_message_at: "2026-06-10T10:00:00.000Z", unread: false, has_attachments: false, case_id: null, from_name: null, from_addr: "a@b.fr" },
      ],
    });
    const getThread = vi.spyOn(api, "getThread").mockResolvedValue({
      thread: { id: "t-recent", subject: "Le plus récent", snippet: null, last_message_at: "2026-06-11T10:00:00.000Z", unread: true, has_attachments: false, case_id: null, from_name: null, from_addr: "a@b.fr" },
      messages: [],
    });
    renderRouted();
    await waitFor(() => expect(getThread).toHaveBeenCalledWith("t-recent"));
  });
  it("taper une recherche affiche les résultats au lieu de la liste du dossier", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [{ id: "a1", provider: "imap", email: "h@b.fr", display_name: null, status: "connected" }] });
    vi.spyOn(api, "listFolders").mockResolvedValue({ data: [{ id: "f1", remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0, message_count: 1 }] });
    vi.spyOn(api, "listThreads").mockResolvedValue({
      data: [{ id: "t1", subject: "Email du dossier", snippet: null, last_message_at: "2026-06-10T10:00:00.000Z", unread: false, has_attachments: false, case_id: null, from_name: null, from_addr: "a@b.fr" }],
    });
    // L'auto-ouverture du premier thread (dossier puis résultat) déclenche getThread.
    vi.spyOn(api, "getThread").mockImplementation((id) =>
      Promise.resolve({
        thread: { id, subject: "x", snippet: null, last_message_at: "2026-06-10T10:00:00.000Z", unread: false, has_attachments: false, case_id: null, from_name: null, from_addr: "a@b.fr" },
        messages: [],
      }),
    );
    const searchSpy = vi.spyOn(api, "searchMailThreads").mockResolvedValue({
      data: [{ id: "t9", subject: "Résultat Qualiopi", snippet: null, last_message_at: "2026-06-11T10:00:00.000Z", unread: false, has_attachments: false, case_id: null, from_name: null, from_addr: "x@y.fr" }],
    });
    renderRouted();
    const input = await screen.findByPlaceholderText(/rechercher/i);
    fireEvent.change(input, { target: { value: "qualiopi" } });
    // Debounce 300 ms (real timers) puis bascule sur les résultats.
    await waitFor(() => expect(screen.getByText(/Résultat Qualiopi/)).toBeTruthy(), { timeout: 2000 });
    expect(searchSpy).toHaveBeenCalledWith({ q: "qualiopi", accountId: "a1" });
    // La liste du dossier n'est plus affichée.
    expect(screen.queryByText(/Email du dossier/)).toBeNull();
  });
});
