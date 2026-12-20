import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LibraryReader } from "../LibraryReader";

/**
 * Le lecteur nourri des réponses HTTP que le service local renvoie vraiment (`online.ts`, `readLegalLibraryDocumentOnline`) :
 * statut, corps `{ error: { message, type } }` et, sur un 429, l'en-tête `Retry-After`. Le hook et le client ne sont
 * pas simulés : seule la réponse du réseau l'est.
 */
function serve(status: number, body: unknown, headers: Record<string, string> = {}) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } }),
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const renderReader = () => render(<LibraryReader jurisdictionId="FR" documentId="LEGIARTI000006901174" onClose={vi.fn()} />);

describe("LibraryReader — réponses réelles du service", () => {
  it("panne du serveur juridique (503) : la panne est dite, jamais « document absent »", async () => {
    serve(503, {
      error: {
        message: "La bibliothèque juridique en ligne est injoignable pour le moment. Vérifiez votre connexion et réessayez.",
        type: "legal_library_online_unavailable",
      },
    });
    renderReader();
    expect(await screen.findByText(/injoignable pour le moment/)).toBeTruthy();
    expect(screen.queryByText(/pas disponible|introuvable|absent/)).toBeNull();
    expect(screen.getByText("Réessayer")).toBeTruthy();
  });

  it("quota atteint (429 + Retry-After) : le délai annoncé est affiché", async () => {
    serve(
      429,
      { error: { message: "Trop de demandes en peu de temps : réessayez dans 30 secondes.", type: "rate_limited" } },
      { "Retry-After": "30" },
    );
    renderReader();
    expect(await screen.findByText(/réessayez dans 30 secondes/)).toBeTruthy();
    expect(screen.queryByText(/pas disponible|introuvable/)).toBeNull();
  });

  it("document introuvable (404) : le dit", async () => {
    serve(404, {
      error: { message: "Ce document n'est pas disponible dans la bibliothèque juridique en ligne pour le moment.", type: "not_found" },
    });
    renderReader();
    expect(await screen.findByText(/n'est pas disponible dans la bibliothèque juridique en ligne/)).toBeTruthy();
  });
});
