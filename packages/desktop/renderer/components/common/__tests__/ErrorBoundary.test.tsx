import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ErrorBoundary } from "../ErrorBoundary";
import { vaultFailureReason } from "@/routes/settings/StorageSection";

afterEach(() => cleanup());

let shouldThrow = true;
function Fragile() {
  if (shouldThrow) throw new TypeError("Cannot read properties of undefined (reading 'state')");
  return <p>Section affichée</p>;
}

describe("ErrorBoundary", () => {
  it("n'affiche pas le message technique et propose Réessayer, qui réaffiche la section", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    shouldThrow = true;
    render(
      <ErrorBoundary>
        <Fragile />
      </ErrorBoundary>,
    );
    expect(screen.queryByText(/Cannot read properties/)).toBeNull();
    expect(screen.getByText(/Cette section n'a pas pu s'afficher/)).toBeTruthy();

    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(screen.getByText("Section affichée")).toBeTruthy();
  });
});

function Lisible(): never {
  throw new Error("Cette affaire est introuvable : elle a peut-être été supprimée.");
}

describe("ErrorBoundary — message", () => {
  it("une erreur déjà rédigée pour l'avocat est affichée (messageUtilisateur), la phrase générique sinon", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Lisible />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Cette affaire est introuvable : elle a peut-être été supprimée.")).toBeTruthy();
    expect(screen.queryByText(/Cette section n'a pas pu s'afficher/)).toBeNull();
  });
});

describe("vaultFailureReason", () => {
  it("traduit les codes de la sauvegarde chiffrée, jamais le code brut", () => {
    expect(vaultFailureReason("locked")).toBe("Praxia est verrouillé. Déverrouillez l'application, puis réessayez.");
    expect(vaultFailureReason("invalid_backup")).toBe("la sauvegarde trouvée est illisible ou endommagée.");
    expect(vaultFailureReason("backup_failed")).toBe("réessayez dans un instant.");
  });
});
