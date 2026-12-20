import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PiecesTab } from "../case-detail/PiecesTab";
import type { CaseDocumentDto } from "@/lib/api/cases";
import { ApiError } from "@/lib/api/client";
import type * as CasesApi from "@/lib/api/cases";

// Mock only the network-calling functions; keep the pure mappers/helpers real.
vi.mock("@/lib/api/cases", async () => {
  const actual = await vi.importActual<typeof CasesApi>("@/lib/api/cases");
  return {
    ...actual,
    listCaseDocuments: vi.fn(),
    importCaseDocuments: vi.fn(),
    uploadCaseDocument: vi.fn(),
    deleteCaseDocument: vi.fn(),
    getCaseIngestionStatus: vi.fn(),
  };
});

const exportMock = vi.hoisted(() => ({ exportCaseDocx: vi.fn(), downloadBlob: vi.fn() }));
vi.mock("@/lib/api/exports", () => ({ exportCaseDocx: exportMock.exportCaseDocx }));
vi.mock("@/lib/download", () => ({ downloadBlob: exportMock.downloadBlob }));

import {
  listCaseDocuments,
  importCaseDocuments,
  uploadCaseDocument,
  deleteCaseDocument,
  getCaseIngestionStatus,
} from "@/lib/api/cases";

const DOC: CaseDocumentDto = {
  id: "doc-1",
  case_id: "uuid-1",
  name: "assignation.pdf",
  size_bytes: 1_258_291,
  sha256: "abc",
  status: "indexed",
  created_at: "2026-05-01T10:00:00Z",
  source_root_name: "root",
  source_relative_path: "assignation.pdf",
  normalized_path: null,
  normalization_engine: null,
  metadata_path: null,
  error: null,
  indexed_at: null,
};

function renderTab() {
  return render(
    <MemoryRouter initialEntries={["/cases/uuid-1/pieces"]}>
      <Routes>
        <Route path="/cases/:id/pieces" element={<PiecesTab />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(listCaseDocuments).mockResolvedValue({ data: [DOC] });
  vi.mocked(importCaseDocuments).mockResolvedValue({ data: [DOC] });
  vi.mocked(uploadCaseDocument).mockResolvedValue({ data: [DOC] });
  vi.mocked(deleteCaseDocument).mockResolvedValue({ removed: true });
  vi.mocked(getCaseIngestionStatus).mockResolvedValue({
    total: 1,
    queued: 0,
    converting: 0,
    chunking: 0,
    indexing: 0,
    indexed: 1,
    failed: 0,
    cancelled: 0,
  });
});

afterEach(() => {
  exportMock.exportCaseDocx.mockReset();
  exportMock.downloadBlob.mockReset();
  cleanup();
  vi.restoreAllMocks();
  delete (window as { praxia?: unknown }).praxia;
});

describe("PiecesTab — import", () => {
  it("web-uploads selected files when the native bridge is absent", async () => {
    const { container } = renderTab();
    await screen.findByText("assignation.pdf");

    // Import button is enabled (no longer disabled in the browser).
    const button = screen.getByRole("button", { name: "Importer" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);

    // Selecting files via the hidden web input uploads each file's bytes.
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["data"], "preuve.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(uploadCaseDocument).toHaveBeenCalledWith("uuid-1", file));
    expect(importCaseDocuments).not.toHaveBeenCalled();
    // first load + reload after upload (+ reload after ingestion settles)
    await waitFor(() => expect(listCaseDocuments).toHaveBeenCalledTimes(3));
  });

  it("imports picked documents, then reloads the list", async () => {
    const pickCaseDocuments = vi
      .fn()
      .mockResolvedValue({ canceled: false, paths: ["/abs/file.pdf"], importGrant: "grant-token-1234567890" });
    (window as { praxia?: unknown }).praxia = { pickCaseDocuments };

    renderTab();
    await screen.findByText("assignation.pdf");

    fireEvent.click(screen.getByRole("button", { name: "Importer" }));

    await waitFor(() =>
      expect(importCaseDocuments).toHaveBeenCalledWith("uuid-1", {
        sourcePaths: ["/abs/file.pdf"],
        importGrant: "grant-token-1234567890",
      }),
    );
    // first load + reload after import (+ reload after ingestion settles)
    await waitFor(() => expect(listCaseDocuments).toHaveBeenCalledTimes(3));
  });

  it("does nothing when the picker is canceled", async () => {
    const pickCaseDocuments = vi.fn().mockResolvedValue({ canceled: true, paths: [] });
    (window as { praxia?: unknown }).praxia = { pickCaseDocuments };

    renderTab();
    await screen.findByText("assignation.pdf");

    fireEvent.click(screen.getByRole("button", { name: "Importer" }));
    await waitFor(() => expect(pickCaseDocuments).toHaveBeenCalled());
    expect(importCaseDocuments).not.toHaveBeenCalled();
  });

  it("surfaces an inline error when import fails", async () => {
    const pickCaseDocuments = vi
      .fn()
      .mockResolvedValue({ canceled: false, paths: ["/abs/file.pdf"], importGrant: "grant-token-1234567890" });
    (window as { praxia?: unknown }).praxia = { pickCaseDocuments };
    vi.mocked(importCaseDocuments).mockRejectedValue(
      new ApiError(400, "API 400", "unsupported document extension: .pdf"),
    );

    renderTab();
    await screen.findByText("assignation.pdf");

    fireEvent.click(screen.getByRole("button", { name: "Importer" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Non importée : file.pdf (format non pris en charge)");
    expect(alert.textContent).not.toContain("unsupported");
  });

  it("import web de plusieurs fichiers : un refus n'arrête pas les autres, bilan fichier par fichier", async () => {
    vi.mocked(uploadCaseDocument).mockImplementation((_id, file) => {
      if (file.name === "archive.zip") return Promise.reject(new ApiError(400, "API 400", "unsupported document extension: .zip"));
      return Promise.resolve({ data: [DOC] });
    });
    const { container } = renderTab();
    await screen.findByText("assignation.pdf");

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const a = new File(["a"], "a.pdf", { type: "application/pdf" });
    const zip = new File(["z"], "archive.zip", { type: "application/zip" });
    const b = new File(["b"], "b.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [a, zip, b] } });

    const alert = await screen.findByRole("alert");
    expect(uploadCaseDocument).toHaveBeenCalledTimes(3);
    expect(alert.textContent).toContain("2 pièces ajoutées");
    expect(alert.textContent).toContain("Non importée : archive.zip (format non pris en charge)");
  });

  it("import natif : les formats refusés sont écartés avant l'envoi, les autres sont importés", async () => {
    const pickCaseDocuments = vi.fn().mockResolvedValue({
      canceled: false,
      paths: ["/abs/a.pdf", "/abs/photos.zip"],
      directories: [],
      importGrant: "grant-token-1234567890",
    });
    (window as { praxia?: unknown }).praxia = { pickCaseDocuments };

    renderTab();
    await screen.findByText("assignation.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Importer" }));

    const alert = await screen.findByRole("alert");
    expect(importCaseDocuments).toHaveBeenCalledWith("uuid-1", {
      sourcePaths: ["/abs/a.pdf"],
      importGrant: "grant-token-1234567890",
    });
    expect(alert.textContent).toContain("1 pièce ajoutée");
    expect(alert.textContent).toContain("Non importée : photos.zip (format non pris en charge)");
  });

  it("import natif : les dossiers signalés par le sélecteur partent tous, quel que soit le point dans leur nom", async () => {
    const dossiers = ["Client S.A.S", "Dossier v2.final", "Dupont.SARL", "M.Roux", "Dr.Smith", "Jean.Paul", "Dossier n°12.bis", "Pièces M. Dupont"].map((n) => `/abs/${n}`);
    const pickCaseDocuments = vi.fn().mockResolvedValue({
      canceled: false,
      paths: [...dossiers, "/abs/a.pdf", "/abs/photos.zip"],
      directories: dossiers,
      importGrant: "grant-token-1234567890",
    });
    (window as { praxia?: unknown }).praxia = { pickCaseDocuments };

    renderTab();
    await screen.findByText("assignation.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Importer" }));

    const alert = await screen.findByRole("alert");
    expect(importCaseDocuments).toHaveBeenCalledWith("uuid-1", {
      sourcePaths: [...dossiers, "/abs/a.pdf"],
      importGrant: "grant-token-1234567890",
    });
    expect(alert.textContent).toContain("Non importée : photos.zip (format non pris en charge)");
  });

  it("import natif : un élément disparu entre le choix et l'import est dit introuvable, pas « format non pris en charge »", async () => {
    const pickCaseDocuments = vi.fn().mockResolvedValue({
      canceled: false,
      paths: ["/abs/a.pdf", "/abs/Dossier Martin"],
      directories: [],
      missing: ["/abs/Dossier Martin"],
      importGrant: "grant-token-1234567890",
    });
    (window as { praxia?: unknown }).praxia = { pickCaseDocuments };

    renderTab();
    await screen.findByText("assignation.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Importer" }));

    const alert = await screen.findByRole("alert");
    expect(importCaseDocuments).toHaveBeenCalledWith("uuid-1", { sourcePaths: ["/abs/a.pdf"], importGrant: "grant-token-1234567890" });
    expect(alert.textContent).toContain("Non importée : Dossier Martin (introuvable : déplacé ou supprimé depuis le choix)");
    expect(alert.textContent).not.toContain("format non pris en charge");
  });

  it("import natif sans indication fichier/dossier (ancien processus principal) : rien n'est écarté, le serveur décide", async () => {
    const pickCaseDocuments = vi.fn().mockResolvedValue({
      canceled: false,
      paths: ["/abs/Dupont.SARL", "/abs/photos.zip"],
      importGrant: "grant-token-1234567890",
    });
    (window as { praxia?: unknown }).praxia = { pickCaseDocuments };

    renderTab();
    await screen.findByText("assignation.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Importer" }));

    await waitFor(() =>
      expect(importCaseDocuments).toHaveBeenCalledWith("uuid-1", {
        sourcePaths: ["/abs/Dupont.SARL", "/abs/photos.zip"],
        importGrant: "grant-token-1234567890",
      }),
    );
  });

  it("import natif : un lot refusé d'un bloc ne prête pas la même cause à chaque fichier", async () => {
    const pickCaseDocuments = vi.fn().mockResolvedValue({
      canceled: false,
      paths: ["/abs/a.pdf", "/abs/b.pdf", "/abs/c.pdf"],
      importGrant: "grant-token-1234567890",
    });
    (window as { praxia?: unknown }).praxia = { pickCaseDocuments };
    vi.mocked(importCaseDocuments).mockRejectedValue(new ApiError(400, "API 400", "document exceeds 100MB cap: /abs/b.pdf"));

    renderTab();
    await screen.findByText("assignation.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Importer" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "Aucun fichier de ce lot n'a été importé : l'un d'eux est trop volumineux (100 Mo au maximum).",
    );
    expect(alert.textContent).not.toContain("a.pdf (");
  });
});

describe("PiecesTab — recherche", () => {
  it("filtre la liste sur l'intitulé, le nom de fichier et le numéro", async () => {
    vi.mocked(listCaseDocuments).mockResolvedValue({
      data: [
        { ...DOC, id: "d1", name: "assignation.pdf", piece_number: 1 },
        { ...DOC, id: "d2", name: "bail.pdf", piece_number: 2, piece_label: "Bail commercial" },
      ],
    });
    renderTab();
    await screen.findByText("assignation.pdf");
    const search = screen.getByRole("searchbox", { name: "Rechercher dans les pièces" });

    fireEvent.change(search, { target: { value: "commercial" } });
    expect(screen.queryByText("assignation.pdf")).toBeNull();
    expect(screen.getByText("Bail commercial")).toBeTruthy();

    fireEvent.change(search, { target: { value: "1" } });
    expect(screen.getByText("assignation.pdf")).toBeTruthy();
    expect(screen.queryByText("Bail commercial")).toBeNull();

    fireEvent.change(search, { target: { value: "jugement" } });
    expect(screen.getByText(/Aucune pièce ne correspond à « jugement »/)).toBeTruthy();
  });

  it("plus de cases à cocher sans effet", async () => {
    renderTab();
    await screen.findByText("assignation.pdf");
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });
});

describe("PiecesTab — delete", () => {
  it("demande confirmation dans un dialogue, puis supprime et recharge", async () => {
    renderTab();
    await screen.findByText("assignation.pdf");

    fireEvent.click(screen.getByRole("button", { name: "Supprimer assignation.pdf" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Supprimer cette pièce ?");
    expect(dialog.textContent).toContain("assignation.pdf");
    expect(deleteCaseDocument).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Supprimer" }));

    await waitFor(() => expect(deleteCaseDocument).toHaveBeenCalledWith("uuid-1", "doc-1"));
    await waitFor(() => expect(listCaseDocuments).toHaveBeenCalledTimes(2));
  });

  it("Annuler ne supprime rien", async () => {
    renderTab();
    await screen.findByText("assignation.pdf");

    fireEvent.click(screen.getByRole("button", { name: "Supprimer assignation.pdf" }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(deleteCaseDocument).not.toHaveBeenCalled();
  });
});

describe("PiecesTab — état vide", () => {
  it("un seul bouton Importer et un texte sans « indexée »", async () => {
    vi.mocked(listCaseDocuments).mockResolvedValue({ data: [] });
    renderTab();
    expect(await screen.findByText("Cliquez sur « Importer » pour ajouter vos fichiers.")).toBeTruthy();
    expect(screen.getAllByText(/Aucune pièce/)).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Importer" })).toHaveLength(1);
    expect(screen.queryByText(/indexée/i)).toBeNull();
  });
});

describe("PiecesTab — arrivée depuis « Ajouter des pièces »", () => {
  it("?import=1 met le focus sur « Importer »", async () => {
    render(
      <MemoryRouter initialEntries={["/cases/uuid-1/pieces?import=1"]}>
        <Routes>
          <Route path="/cases/:id/pieces" element={<PiecesTab />} />
        </Routes>
      </MemoryRouter>,
    );
    const button = await screen.findByRole("button", { name: "Importer" });
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("sans ?import=1, le focus n'est pas volé", async () => {
    renderTab();
    const button = await screen.findByRole("button", { name: "Importer" });
    expect(document.activeElement).not.toBe(button);
  });
});

describe("PiecesTab — bordereau Word", () => {
  it("désactivé sans pièce", async () => {
    vi.mocked(listCaseDocuments).mockResolvedValue({ data: [] });
    renderTab();
    await screen.findByText("Aucune pièce");
    const button = screen.getByRole("button", { name: /Bordereau \(Word\)/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("lot 2 : bordereau exporté → confirmation « Fichier « … » créé. »", async () => {
    exportMock.exportCaseDocx.mockResolvedValue({ blob: new Blob(["x"]), filename: "REF-bordereau-2026-11-14.docx" });
    renderTab();
    await screen.findByText("assignation.pdf");
    fireEvent.click(screen.getByRole("button", { name: /Bordereau \(Word\)/ }));
    expect(await screen.findByText("Fichier « REF-bordereau-2026-11-14.docx » créé.")).toBeTruthy();
  });

  it("avec des pièces : exporte le bordereau et télécharge le fichier", async () => {
    const blob = new Blob(["x"]);
    exportMock.exportCaseDocx.mockResolvedValue({ blob, filename: "REF-bordereau-2026-11-14.docx" });
    renderTab();
    await screen.findByText("assignation.pdf");
    const button = screen.getByRole("button", { name: /Bordereau \(Word\)/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(exportMock.downloadBlob).toHaveBeenCalledWith(blob, "REF-bordereau-2026-11-14.docx"));
    expect(exportMock.exportCaseDocx).toHaveBeenCalledWith("uuid-1", { kind: "bordereau" });
  });

  it("échec : message d'erreur annoncé, bouton de nouveau actif", async () => {
    exportMock.exportCaseDocx.mockRejectedValue(new Error("boom"));
    renderTab();
    await screen.findByText("assignation.pdf");
    fireEvent.click(screen.getByRole("button", { name: /Bordereau \(Word\)/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Le bordereau n'a pas pu être exporté");
    expect(exportMock.downloadBlob).not.toHaveBeenCalled();
    await waitFor(() =>
      expect((screen.getByRole("button", { name: /Bordereau \(Word\)/ }) as HTMLButtonElement).disabled).toBe(false),
    );
  });
});
