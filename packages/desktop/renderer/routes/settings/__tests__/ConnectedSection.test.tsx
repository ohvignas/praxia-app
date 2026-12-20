import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ConnectedSection } from "../ConnectedSection";
import * as api from "@/lib/api/mail";

// ConnectedSection utilise useSearchParams (retour du callback OAuth) → besoin d'un Router.
const renderRouted = () => render(<MemoryRouter><ConnectedSection /></MemoryRouter>);

afterEach(() => cleanup());

describe("ConnectedSection", () => {
  it("liste les comptes et permet la déconnexion", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [{ id: "a1", provider: "imap", email: "h@b.fr", display_name: "Me V.", status: "connected" }] });
    const disconnect = vi.spyOn(api, "disconnectAccount").mockResolvedValue({ ok: true });
    renderRouted();
    await waitFor(() => expect(screen.getByText("h@b.fr")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /déconnecter/i }));
    await waitFor(() => expect(disconnect).toHaveBeenCalledWith("a1"));
  });
  it("affiche le CTA Connecter quand aucun compte", async () => {
    vi.spyOn(api, "listMailAccounts").mockResolvedValue({ data: [] });
    renderRouted();
    await waitFor(() => expect(screen.getByRole("button", { name: /connecter un compte/i })).toBeTruthy());
  });
});
