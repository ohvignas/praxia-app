import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { StorageHealthCard } from "../steps/StorageHealthCard";
import type { StorageHealth } from "../../../praxia-bridge.d";
import { computeStorageRequirement, type StorageRequirement } from "../../../../electron/storage-requirement";

const GB = 1024 ** 3;

function makeHealth(overrides: Partial<StorageHealth> = {}): StorageHealth {
  return {
    freeBytes: 142 * GB,
    homeFreeBytes: null,
    sameVolumeAsHome: true,
    warnings: [],
    ...overrides,
  };
}

const ONLINE = computeStorageRequirement({ chatModel: { kind: "online" }, library: "online" });
const LOCAL_6G = computeStorageRequirement({ chatModel: { kind: "local", sizeBytes: 6 * GB }, library: "online" });

function renderCard(health: StorageHealth | null, requirement: StorageRequirement = LOCAL_6G, extra: { loading?: boolean } = {}) {
  return render(
    <StorageHealthCard
      health={health}
      requirement={requirement}
      loading={extra.loading ?? false}
    />,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StorageHealthCard", () => {
  it("affiche l'espace disponible formaté en Go", () => {
    renderCard(makeHealth());
    expect(screen.getByText(/142\s*Go disponibles/)).not.toBeNull();
  });

  it("détaille l'espace nécessaire élément par élément", () => {
    renderCard(makeHealth());
    expect(screen.getByText("Modèle IA de conversation").closest("li")?.textContent).toMatch(/6\s*Go/);
    // Modèle local : pas de masquage avant envoi, donc pas de ligne GLiNER.
    expect(screen.queryByText("Modèle d'anonymisation")).toBeNull();
    expect(screen.getByText("Modèle de recherche dans vos pièces")).not.toBeNull();
    expect(screen.getByText("Bibliothèque juridique").closest("li")?.textContent).toMatch(/en ligne, rien à télécharger/);
  });

  it("modèle en ligne : rien à télécharger pour la conversation", () => {
    renderCard(makeHealth(), ONLINE);
    expect(screen.getByText("Modèle IA de conversation").closest("li")?.textContent).toMatch(/en ligne, rien à télécharger/);
    expect(screen.getByText("Modèle d'anonymisation")).not.toBeNull();
  });

  it("dossier personnel sur un autre disque : un total par disque", () => {
    renderCard(makeHealth({ sameVolumeAsHome: false, homeFreeBytes: 50 * GB }));
    expect(screen.getByText("Disque du dossier de données")).not.toBeNull();
    expect(screen.getByText("Disque du dossier personnel")).not.toBeNull();
  });

  it("même disque : un seul total", () => {
    renderCard(makeHealth());
    expect(screen.getByText("Total sur ce disque")).not.toBeNull();
    expect(screen.queryByText("Disque du dossier personnel")).toBeNull();
  });

  it("espace insuffisant : disponible et nécessaire chiffrés", () => {
    renderCard(makeHealth({ freeBytes: 3 * GB }));
    expect(screen.getByText(/Espace insuffisant : 3\s*Go disponibles, \d+(,\d)?\s*Go nécessaires/)).not.toBeNull();
  });

  it("même 3 Go suffisent avec un modèle en ligne", () => {
    renderCard(makeHealth({ freeBytes: 4 * GB }), ONLINE);
    expect(screen.queryByText(/Espace insuffisant/)).toBeNull();
  });

  it("affiche le warning cloud-sync ; la coche « Je comprends le risque » n'est pas dans la carte (pied de l'accueil)", () => {
    renderCard(makeHealth({ warnings: [{ kind: "cloud-sync", detail: "Cet emplacement est synchronisé vers le cloud." }] }));
    expect(screen.getByText(/synchronisé vers le cloud/i)).not.toBeNull();
    expect(screen.queryByLabelText(/Je comprends le risque/i)).toBeNull();
  });

  it("affiche le warning filevault-off", () => {
    renderCard(
      makeHealth({ warnings: [{ kind: "filevault-off", detail: "Le disque de ce Mac n'est pas chiffré (FileVault désactivé)." }] }),
    );
    expect(screen.getByText(/FileVault désactivé/i)).not.toBeNull();
    expect(screen.queryByLabelText(/Je comprends le risque/i)).toBeNull();
  });

  it("affiche toujours le rappel chiffrement AES-256", () => {
    renderCard(makeHealth());
    expect(screen.getByText(/AES-256/)).not.toBeNull();
  });

  it("loading → indicateur d'analyse, pas de chiffres", () => {
    renderCard(null, LOCAL_6G, { loading: true });
    expect(screen.getByText(/Analyse de l'emplacement/i)).not.toBeNull();
    expect(screen.queryByText(/Go disponibles/)).toBeNull();
  });
});
