import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUpdateState } from "../../../praxia-bridge.d";
import { AppUpdateBanner } from "../AppUpdateBanner";

let emit: ((s: AppUpdateState) => void) | null = null;
const installAppUpdate = vi.fn();

// AppUpdateBanner utilise useNavigate → wrapper Router obligatoire. On expose la
// route /settings/release-notes pour vérifier la navigation du lien « nouveautés ».
function renderBanner() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<AppUpdateBanner />} />
        <Route path="/settings/release-notes" element={<div>NOUVEAUTÉS_ROUTE</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  emit = null;
  installAppUpdate.mockReset();
  (window as unknown as { praxia: unknown }).praxia = {
    onAppUpdateState: (cb: (s: AppUpdateState) => void) => {
      emit = cb;
      return () => {};
    },
    installAppUpdate,
  };
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: unknown }).praxia;
});

describe("AppUpdateBanner", () => {
  it("rien tant qu'aucune MAJ ; bouton Redémarrer quand téléchargée → installAppUpdate", async () => {
    renderBanner();
    expect(screen.queryByText(/mise à jour/i)).toBeNull();

    emit?.({ status: "downloading", percent: 40 });
    await waitFor(() => expect(screen.getByText(/Téléchargement de la mise à jour/i)).toBeTruthy());
    expect(screen.queryByRole("button", { name: /Redémarrer/i })).toBeNull();

    emit?.({ status: "downloaded", version: "0.1.2" });
    await waitFor(() => expect(screen.getByText(/0\.1\.2/)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Redémarrer/i }));
    expect(installAppUpdate).toHaveBeenCalledTimes(1);
  });

  it("affiche « Voir les nouveautés » sans notes et navigue vers les Réglages", async () => {
    renderBanner();
    emit?.({ status: "downloaded", version: "0.1.2" });
    await waitFor(() => expect(screen.getByRole("button", { name: /Voir les nouveautés/i })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Voir les nouveautés/i }));
    await waitFor(() => expect(screen.getByText("NOUVEAUTÉS_ROUTE")).toBeTruthy());
  });

  it("affiche les notes inline quand présentes (max 5) et masque le lien vers les Réglages", async () => {
    renderBanner();
    emit?.({
      status: "downloaded",
      version: "0.2.0",
      notes: ["Amélioration des performances", "Nouveau moteur de recherche", "Correction d'un crash"],
    });
    await waitFor(() => expect(screen.getByText(/0\.2\.0/)).toBeTruthy());
    expect(screen.getByText("Amélioration des performances")).toBeTruthy();
    expect(screen.getByText("Nouveau moteur de recherche")).toBeTruthy();
    expect(screen.getByText("Correction d'un crash")).toBeTruthy();
    // lien fallback absent quand notes présentes
    expect(screen.queryByRole("button", { name: /Voir les nouveautés/i })).toBeNull();
    // bouton Redémarrer toujours présent
    expect(screen.getByRole("button", { name: /Redémarrer/i })).toBeTruthy();
  });

  it("n'affiche que les 5 premières notes si plus de 5 fournies", async () => {
    renderBanner();
    emit?.({
      status: "downloaded",
      version: "0.3.0",
      notes: ["Note 1", "Note 2", "Note 3", "Note 4", "Note 5", "Note 6"],
    });
    await waitFor(() => expect(screen.getByText("Note 1")).toBeTruthy());
    expect(screen.getByText("Note 5")).toBeTruthy();
    expect(screen.queryByText("Note 6")).toBeNull();
  });
});
