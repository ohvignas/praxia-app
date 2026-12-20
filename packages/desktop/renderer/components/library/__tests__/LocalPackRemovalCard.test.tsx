import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocalPackRemovalCard, formatFreedSpace } from "../LocalPackRemovalCard";
import type { LocalLegalPackRemovalStatus, PraxiaBridge } from "../../../praxia-bridge.d";

const GB = 1024 ** 3;

function install(status: LocalLegalPackRemovalStatus, remove = vi.fn(() => Promise.resolve({ status: "removed" as const, bytes: status.bytes }))) {
  const getStatus = vi.fn(() => Promise.resolve(status));
  (window as { praxia?: Partial<PraxiaBridge> }).praxia = { getLocalLegalPackRemovalStatus: getStatus, removeLocalLegalPack: remove };
  return { getStatus, remove };
}

afterEach(() => {
  cleanup();
  delete (window as { praxia?: Partial<PraxiaBridge> }).praxia;
});

describe("LocalPackRemovalCard", () => {
  it("renders nothing when there is no local pack", async () => {
    const { getStatus } = install({ present: false, bytes: 0, canRemove: false });
    const { container } = render(<LocalPackRemovalCard />);
    await waitFor(() => expect(getStatus).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("renders nothing on an app that does not expose the removal channels", () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {};
    const { container } = render(<LocalPackRemovalCard />);
    expect(container.textContent).toBe("");
  });

  it("shows the size and never deletes on the first click: an explicit confirmation is required", async () => {
    const { remove } = install({ present: true, bytes: 29.4 * GB, canRemove: true });
    render(<LocalPackRemovalCard />);
    await waitFor(() => screen.getByText(/Ancienne bibliothèque locale : 29,4 Go sur ce Mac/));
    expect(remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Supprimer…/ }));
    expect(remove).not.toHaveBeenCalled();
    expect(screen.getByText(/29,4 Go seront libérés sur ce Mac\. Cette suppression est définitive\./)).not.toBeNull();
    expect(screen.getByText(/Vos affaires, vos pièces et la base de votre cabinet ne sont pas touchées/)).not.toBeNull();
    expect(screen.getByText(/sans connexion\s+ou sans licence active, aucune recherche juridique n'est possible/)).not.toBeNull();
    expect(screen.getByText(/ne sera plus possible sans la retélécharger en entier/)).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(remove).not.toHaveBeenCalled();
  });

  it("deletes only after « Supprimer définitivement », sends no argument, then says what was freed", async () => {
    const { remove } = install({ present: true, bytes: 29.4 * GB, canRemove: true });
    render(<LocalPackRemovalCard />);
    await waitFor(() => screen.getByRole("button", { name: /Supprimer…/ }));
    fireEvent.click(screen.getByRole("button", { name: /Supprimer…/ }));
    fireEvent.click(screen.getByRole("button", { name: /Supprimer définitivement/ }));
    await waitFor(() => screen.getByText(/Bibliothèque locale supprimée : 29,4 Go libérés/));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith();
  });

  it("online search not working on this Mac: no delete button, and the reason is given", async () => {
    install({ present: true, bytes: 2 * GB, canRemove: false, reason: "online_not_working" });
    render(<LocalPackRemovalCard />);
    await waitFor(() => screen.getByText(/tant que la recherche en ligne ne fonctionne pas sur ce poste/));
    expect(screen.queryByRole("button", { name: /Supprimer/ })).toBeNull();
  });

  it("local pack still in use: no delete button", async () => {
    install({ present: true, bytes: 2 * GB, canRemove: false, reason: "pack_still_used" });
    render(<LocalPackRemovalCard />);
    await waitFor(() => screen.getByText(/encore utilisée pour la recherche juridique/));
    expect(screen.queryByRole("button", { name: /Supprimer/ })).toBeNull();
  });

  it("refused by the main process: says the removal did not complete", async () => {
    const remove = vi.fn(() => Promise.resolve({ status: "refused" as const, reason: "online_not_working" }));
    install({ present: true, bytes: 2 * GB, canRemove: true }, remove as never);
    render(<LocalPackRemovalCard />);
    await waitFor(() => screen.getByRole("button", { name: /Supprimer…/ }));
    fireEvent.click(screen.getByRole("button", { name: /Supprimer…/ }));
    fireEvent.click(screen.getByRole("button", { name: /Supprimer définitivement/ }));
    await waitFor(() => screen.getByText(/n'a pas été supprimée entièrement\. Vos affaires et vos pièces ne sont pas touchées/));
  });

  it("refused after a partial removal: says part of it is already gone", async () => {
    const remove = vi.fn(() => Promise.resolve({ status: "refused" as const, reason: "io_error", alreadyRemoved: 2 }));
    install({ present: true, bytes: 2 * GB, canRemove: true }, remove as never);
    render(<LocalPackRemovalCard />);
    await waitFor(() => screen.getByRole("button", { name: /Supprimer…/ }));
    fireEvent.click(screen.getByRole("button", { name: /Supprimer…/ }));
    fireEvent.click(screen.getByRole("button", { name: /Supprimer définitivement/ }));
    await waitFor(() => screen.getByText(/2 parties de la bibliothèque avaient déjà été supprimées/));
  });

  it("formats sizes in Go or Mo", () => {
    expect(formatFreedSpace(1.6 * GB)).toBe("1,6\u00a0Go");
    expect(formatFreedSpace(300 * 1024 ** 2)).toBe("300\u00a0Mo");
  });
});
