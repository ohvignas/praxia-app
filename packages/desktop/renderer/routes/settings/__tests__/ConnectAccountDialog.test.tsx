import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { ConnectAccountDialog } from "../ConnectAccountDialog";
import * as api from "@/lib/api/mail";

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: unknown }).praxia;
});

describe("ConnectAccountDialog", () => {
  it("soumet une connexion IMAP et notifie le succès", async () => {
    vi.spyOn(api, "connectImap").mockResolvedValue({ id: "a1", provider: "imap", email: "h@b.fr", display_name: null, status: "connected" });
    const onConnected = vi.fn();
    render(<ConnectAccountDialog open onClose={() => {}} onConnected={onConnected} />);
    // IMAP manuel est replié par défaut : le formulaire ne s'affiche qu'après dépliage.
    expect(screen.queryByLabelText(/adresse email/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /connexion manuelle \(IMAP\)/i }));
    fireEvent.change(screen.getByLabelText(/adresse email/i), { target: { value: "h@b.fr" } });
    fireEvent.change(screen.getByLabelText(/serveur imap/i), { target: { value: "imap.b.fr" } });
    fireEvent.change(screen.getByLabelText(/mot de passe/i), { target: { value: "secret" } });
    fireEvent.change(screen.getByLabelText(/serveur smtp/i), { target: { value: "smtp.b.fr" } });
    fireEvent.click(screen.getByRole("button", { name: /^connecter$/i }));
    await waitFor(() => expect(onConnected).toHaveBeenCalledWith("a1"));
  });
  it("affiche les boutons OAuth, désactivés sans bridge", () => {
    render(<ConnectAccountDialog open onClose={() => {}} onConnected={() => {}} />);
    const ms = screen.getByRole("button", { name: /microsoft 365/i }) as HTMLButtonElement;
    expect(ms).toBeTruthy();
    expect(ms.disabled).toBe(true); // pas de window.praxia.oauthMicrosoftConfigured en jsdom
  });
  it("active + connecte via le bridge Microsoft configuré", async () => {
    const acc = { id: "m1", provider: "microsoft", email: "h@b.fr", display_name: null, status: "connected" };
    vi.spyOn(api, "connectMicrosoft").mockResolvedValue(acc);
    (window as unknown as { praxia: unknown }).praxia = {
      oauthMicrosoftConfigured: async () => true,
      oauthMicrosoft: async () => ({ email: "h@b.fr", accessToken: "AT", refreshToken: "RT", expiresAt: 0 }),
    };
    const onConnected = vi.fn();
    render(<ConnectAccountDialog open onClose={() => {}} onConnected={onConnected} />);
    const ms = (await screen.findByRole("button", { name: /microsoft 365/i })) as HTMLButtonElement;
    await waitFor(() => expect(ms.disabled).toBe(false));
    fireEvent.click(ms);
    await waitFor(() => expect(onConnected).toHaveBeenCalledWith("m1"));
    delete (window as unknown as { praxia?: unknown }).praxia;
  });
  it("active + connecte via le bridge Gmail configuré", async () => {
    const acc = { id: "g1", provider: "gmail", email: "h@gmail.com", display_name: null, status: "connected" };
    vi.spyOn(api, "connectGmail").mockResolvedValue(acc);
    (window as unknown as { praxia: unknown }).praxia = {
      oauthGoogleConfigured: async () => true,
      oauthGoogle: async () => ({ email: "h@gmail.com", accessToken: "AT", refreshToken: "RT", expiresAt: 0 }),
    };
    const onConnected = vi.fn();
    render(<ConnectAccountDialog open onClose={() => {}} onConnected={onConnected} />);
    const g = await screen.findByRole("button", { name: /gmail/i }) as HTMLButtonElement;
    await waitFor(() => expect(g.disabled).toBe(false));
    fireEvent.click(g);
    await waitFor(() => expect(onConnected).toHaveBeenCalledWith("g1"));
    delete (window as unknown as { praxia?: unknown }).praxia;
  });
});

describe("ConnectAccountDialog — annulation OAuth", () => {
  it("Fermer pendant l'OAuth Gmail appelle oauthCancel et ferme le dialog", async () => {
    const oauthCancel = vi.fn().mockResolvedValue(undefined);
    // Promesse OAuth qui ne se résout jamais d'elle-même → simule l'attente du callback.
    const oauthGoogle = vi.fn(
      () => new Promise(() => {}) as Promise<never>,
    );
    (window as unknown as { praxia: unknown }).praxia = {
      oauthGoogleConfigured: () => Promise.resolve(true),
      oauthMicrosoftConfigured: () => Promise.resolve(false),
      oauthGoogle,
      oauthCancel,
    };

    const onClose = vi.fn();
    render(<ConnectAccountDialog open onClose={onClose} onConnected={() => {}} />);

    const gmailBtn = (await screen.findByRole("button", { name: /connecter gmail/i })) as HTMLButtonElement;
    await waitFor(() => expect(gmailBtn.disabled).toBe(false));
    fireEvent.click(gmailBtn);
    await waitFor(() => expect(oauthGoogle).toHaveBeenCalledTimes(1));

    // La croix de fermeture (aria-label « Fermer ») doit annuler l'OAuth en cours.
    fireEvent.click(screen.getByLabelText("Fermer"));

    expect(oauthCancel).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
