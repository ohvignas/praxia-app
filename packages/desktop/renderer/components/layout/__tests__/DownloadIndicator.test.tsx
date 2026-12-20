import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DownloadIndicator } from "../DownloadIndicator";
import { DownloadProgressProvider } from "../../../hooks/useDownloadProgress";
import type { LegalPackInstallProgress, ModelInstallProgress } from "../../../praxia-bridge";

type PackCb = (p: LegalPackInstallProgress) => void;
type ModelCb = (p: ModelInstallProgress) => void;

const packListeners: PackCb[] = [];
const modelListeners: ModelCb[] = [];

// La souscription aux flux de progression vit dans le provider (monté à la racine,
// avec le header) ; DownloadIndicator lit l'état partagé. On le wrappe donc ici
// pour que `packListeners`/`modelListeners` soient peuplés par le provider.
function renderIndicator() {
  return render(
    <MemoryRouter>
      <DownloadProgressProvider>
        <DownloadIndicator />
      </DownloadProgressProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  packListeners.length = 0;
  modelListeners.length = 0;
  (window as { praxia?: unknown }).praxia = {
    onLegalPackInstallProgress: (cb: PackCb) => {
      packListeners.push(cb);
      return () => {};
    },
    onModelInstallProgress: (cb: ModelCb) => {
      modelListeners.push(cb);
      return () => {};
    },
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as { praxia?: unknown }).praxia;
});

describe("DownloadIndicator", () => {
  it("ne rend rien quand le bridge est absent", () => {
    delete (window as { praxia?: unknown }).praxia;
    const { container } = renderIndicator();
    expect(container.firstChild).toBeNull();
  });

  it("ne rend rien tant qu'aucun téléchargement n'est actif", () => {
    const { container } = renderIndicator();
    expect(container.firstChild).toBeNull();
  });

  it("affiche la progression du pack (« Bibliothèque 42 % »)", () => {
    const { getByText } = renderIndicator();
    act(() => packListeners[0]!({ percent: 42, phase: "download" }));
    expect(getByText(/Bibliothèque 42 %/)).toBeTruthy();
  });

  it("affiche la VERSION réelle du pack pendant l'installation", () => {
    const { getByText } = renderIndicator();
    act(() => packListeners[0]!({ percent: 42, phase: "download", version: "2026.06.04" }));
    expect(getByText(/Bibliothèque v2026\.06\.04 42 %/)).toBeTruthy();
  });

  it("affiche la progression de l'IA locale (« IA locale 13 % »), sans nom de modèle", () => {
    const { getByText, queryByText } = renderIndicator();
    act(() => modelListeners[0]!({ model: "gemma4:26b", status: "pulling", percent: 13 }));
    expect(getByText(/IA locale 13 %/)).toBeTruthy();
    // Le nom technique du modèle ne doit JAMAIS apparaître.
    expect(queryByText(/gemma4/)).toBeNull();
  });

  it("dé-vibre : deux modèles en pull simultané -> UNE progression moyenne stable", () => {
    const { getByText, queryByText } = renderIndicator();
    // Modèle de chat à 80 % et embed bge-m3 à 20 % sur le même flux : sans agrégation,
    // l'affichage vibrerait entre 80 et 20. Agrégé -> moyenne 50 %.
    act(() => modelListeners[0]!({ model: "qwen3.5:4b", status: "pulling", percent: 80 }));
    act(() => modelListeners[0]!({ model: "bge-m3:latest", status: "pulling", percent: 20 }));
    expect(getByText(/IA locale 50 %/)).toBeTruthy();
    expect(queryByText(/qwen|bge-m3/)).toBeNull();
  });

  it("affiche les deux téléchargements actifs côte à côte", () => {
    const { getByText } = renderIndicator();
    act(() => packListeners[0]!({ percent: 42, phase: "download" }));
    act(() => modelListeners[0]!({ model: "gemma4:26b", status: "pulling", percent: 13 }));
    expect(getByText(/Bibliothèque 42 %/)).toBeTruthy();
    expect(getByText(/IA locale 13 %/)).toBeTruthy();
  });

  it("pack terminé → la progression disparaît, badge « prête ✓ » pendant 5 s", () => {
    vi.useFakeTimers();
    const { queryByText, getByText } = renderIndicator();
    act(() => packListeners[0]!({ percent: 42, phase: "download" }));
    act(() => packListeners[0]!({ percent: 100, phase: "done" }));
    expect(queryByText(/Bibliothèque 42/)).toBeNull();
    expect(getByText(/Bibliothèque juridique prête/)).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(queryByText(/Bibliothèque juridique prête/)).toBeNull();
  });

  it("phase error → badge d'erreur avec le message, JAMAIS « prête »", () => {
    const { queryByText, getByText, getByRole } = renderIndicator();
    act(() => packListeners[0]!({ percent: 0, phase: "download" }));
    act(() =>
      packListeners[0]!({
        percent: 100,
        phase: "error",
        // Forme du message composé par le processus principal (main.ts, préflight disque).
        message: "Espace disque insuffisant — 35 Go requis, 33 Go libres. Libérez de l'espace puis relancez l'installation.",
      }),
    );
    expect(queryByText(/Bibliothèque juridique prête/)).toBeNull();
    expect(getByRole("alert")).toBeTruthy();
    expect(getByText(/Espace disque insuffisant/)).toBeTruthy();
  });

  it("phase error avec la cause technique brute : un texte générique, jamais la cause", () => {
    const { getByText, queryByText } = renderIndicator();
    act(() =>
      packListeners[0]!({
        percent: 100,
        phase: "error",
        message: "L'installation de la bibliothèque a échoué : ENOENT: no such file or directory, open '/Users/x/pack.tar'",
      }),
    );
    expect(getByText("L'installation de la bibliothèque juridique a échoué. Réessayez.")).toBeTruthy();
    expect(queryByText(/ENOENT|\/Users\//)).toBeNull();
  });

  it("badge d'erreur : fermable au clic, et effacé par une nouvelle installation", () => {
    const { queryByText, getByLabelText } = renderIndicator();
    act(() => packListeners[0]!({ percent: 100, phase: "error", message: "Échec réseau." }));
    expect(queryByText(/Échec réseau/)).toBeTruthy();
    // Nouvelle install → l'erreur précédente disparaît au profit de la progression.
    act(() => packListeners[0]!({ percent: 1, phase: "download" }));
    expect(queryByText(/Échec réseau/)).toBeNull();
    // Nouvelle erreur, fermée à la main cette fois.
    act(() => packListeners[0]!({ percent: 100, phase: "error", message: "Échec réseau." }));
    act(() => {
      getByLabelText("Fermer l'erreur").click();
    });
    expect(queryByText(/Échec réseau/)).toBeNull();
  });

  it("modèle à 100 % → disparition", () => {
    const { queryByText, getByText } = renderIndicator();
    act(() => modelListeners[0]!({ model: "gemma4:26b", status: "pulling", percent: 99 }));
    expect(getByText(/IA locale 99 %/)).toBeTruthy();
    act(() => modelListeners[0]!({ model: "gemma4:26b", status: "success", percent: 100 }));
    expect(queryByText(/IA locale/)).toBeNull();
  });
});
