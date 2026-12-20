import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { RestoreFromPhraseScreen } from "../RestoreFromPhraseScreen";

const PHRASE = Array.from({ length: 24 }, (_, i) => `mot${i + 1}`).join(" ");

afterEach(cleanup);

function setup(result: unknown, chooseResult: unknown = { configured: false, canceled: true }) {
  const restore = vi.fn().mockResolvedValue(result);
  const onRestored = vi.fn();
  const chooseStorage = vi.fn().mockResolvedValue(chooseResult);
  const onStorageChanged = vi.fn();
  render(
    <RestoreFromPhraseScreen restore={restore} onRestored={onRestored} chooseStorage={chooseStorage} onStorageChanged={onStorageChanged} />,
  );
  const field = screen.getByLabelText(/phrase de récupération/i);
  const submit = screen.getByRole("button", { name: "Restaurer" });
  return { restore, onRestored, field, submit, chooseStorage, onStorageChanged };
}

describe("RestoreFromPhraseScreen", () => {
  it("explique la situation sans proposer de repartir de zéro", () => {
    setup({ restored: true, servicesStarted: true });
    expect(screen.getByRole("heading", { name: /restaurer votre base/i })).toBeTruthy();
    expect(screen.queryByText(/nouvelle base|recommencer/i)).toBeNull();
  });

  it("bouton inactif tant que les 24 mots ne sont pas saisis", () => {
    const { field, submit } = setup({ restored: true, servicesStarted: true });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: "trois mots seulement" } });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: PHRASE } });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
  });

  it("phrase acceptée : la porte reprend la main", async () => {
    const { restore, onRestored, field, submit } = setup({ restored: true, servicesStarted: true });
    fireEvent.change(field, { target: { value: PHRASE } });
    fireEvent.click(submit);
    await vi.waitFor(() => expect(onRestored).toHaveBeenCalledOnce());
    expect(restore).toHaveBeenCalledWith(PHRASE);
  });

  it("phrase invalide : message, la saisie reste", async () => {
    const { onRestored, field, submit } = setup({ restored: false, reason: "invalid_phrase" });
    fireEvent.change(field, { target: { value: PHRASE } });
    fireEvent.click(submit);
    expect((await screen.findByRole("alert")).textContent).toMatch(/pas valide/);
    expect(onRestored).not.toHaveBeenCalled();
    expect((field as HTMLTextAreaElement).value).toBe(PHRASE);
  });

  it("la base ne s'ouvre pas avec cette phrase : message, nouvel essai possible", async () => {
    const { field, submit } = setup({ restored: false, reason: "not_opened" });
    fireEvent.change(field, { target: { value: PHRASE } });
    fireEvent.click(submit);
    expect((await screen.findByRole("alert")).textContent).toMatch(/ne s'est pas ouverte/);
    expect((submit as HTMLButtonElement).disabled).toBe(false);
  });

  it("services en échec : message, « Réessayer » relance la restauration avec la même phrase", async () => {
    const { restore, field, submit } = setup({ restored: false, reason: "services_failed" });
    fireEvent.change(field, { target: { value: PHRASE } });
    fireEvent.click(submit);
    expect((await screen.findByRole("alert")).textContent).toMatch(/services de Praxia n'ont pas démarré/);
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    await vi.waitFor(() => expect(restore).toHaveBeenCalledTimes(2));
    expect(restore).toHaveBeenLastCalledWith(PHRASE);
  });

  it("sel introuvable : message dédié (fichier praxia.salt absent du dossier de données)", async () => {
    const { field, submit } = setup({ restored: false, reason: "salt_missing" });
    fireEvent.change(field, { target: { value: PHRASE } });
    fireEvent.click(submit);
    expect((await screen.findByRole("alert")).textContent).toMatch(/praxia\.salt/);
  });

  it("« Choisir un autre dossier de données » : dossier accepté → la porte relit l'état", async () => {
    const { chooseStorage, onStorageChanged } = setup(
      { restored: true, servicesStarted: true },
      { configured: true, dataRoot: "/Users/x/Praxia Data", restarted: false },
    );
    fireEvent.click(screen.getByRole("button", { name: /choisir un autre dossier de données/i }));
    await vi.waitFor(() => expect(onStorageChanged).toHaveBeenCalledOnce());
    expect(chooseStorage).toHaveBeenCalledOnce();
  });

  it("« Choisir un autre dossier de données » : dossier refusé → phrase fixe, rien ne change", async () => {
    const { onStorageChanged } = setup({ restored: true, servicesStarted: true }, { configured: false, code: "not-writable" });
    fireEvent.click(screen.getByRole("button", { name: /choisir un autre dossier de données/i }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/ne peut pas écrire/);
    expect(onStorageChanged).not.toHaveBeenCalled();
  });

  it("« Choisir un autre dossier de données » : boîte annulée → rien", async () => {
    const { chooseStorage, onStorageChanged } = setup({ restored: true, servicesStarted: true });
    fireEvent.click(screen.getByRole("button", { name: /choisir un autre dossier de données/i }));
    await vi.waitFor(() => expect(chooseStorage).toHaveBeenCalledOnce());
    expect(onStorageChanged).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("échec technique : message, nouvel essai possible", async () => {
    const restore = vi.fn().mockRejectedValue(new Error("boom"));
    render(<RestoreFromPhraseScreen restore={restore} onRestored={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/phrase de récupération/i), { target: { value: PHRASE } });
    fireEvent.click(screen.getByRole("button", { name: "Restaurer" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Réessayez/);
  });
});
