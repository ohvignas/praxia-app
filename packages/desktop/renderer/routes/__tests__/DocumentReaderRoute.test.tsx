import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DocumentReaderRoute } from "../case-detail/DocumentReaderRoute";
import type { CaseDocumentDto } from "@/lib/api/cases";
import type * as CasesApi from "@/lib/api/cases";

vi.mock("@/lib/api/cases", async () => {
  const actual = await vi.importActual<typeof CasesApi>("@/lib/api/cases");
  return { ...actual, listCaseDocuments: vi.fn(), getCaseDocumentContent: vi.fn(), retryCaseDocument: vi.fn() };
});

import { listCaseDocuments, getCaseDocumentContent, retryCaseDocument } from "@/lib/api/cases";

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
  chunk_count: null,
};

function renderReader(docId: string, search = "") {
  return render(
    <MemoryRouter initialEntries={[`/cases/uuid-1/pieces/${docId}${search}`]}>
      <Routes>
        <Route path="/cases/:id/pieces/:docId" element={<DocumentReaderRoute />} />
      </Routes>
    </MemoryRouter>,
  );
}

// PDFs now default to the PDF view; the indexed-text assertions need the
// "Texte extrait" toggle.
async function showIndexedText() {
  fireEvent.click(await screen.findByText("Texte extrait"));
}

beforeEach(() => {
  vi.mocked(listCaseDocuments).mockResolvedValue({ data: [DOC] });
  vi.mocked(getCaseDocumentContent).mockResolvedValue({
    documentId: "doc-1",
    format: "markdown",
    content: "",
    truncated: false,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DocumentReaderRoute", () => {
  it("shows the real document metadata for the matching docId", async () => {
    renderReader("doc-1");
    await showIndexedText();
    // The 2-pane layout renders the doc name in several places (rail, toolbar, h1).
    const nameEls = await screen.findAllByText("assignation.pdf");
    expect(nameEls.length).toBeGreaterThan(0);
    // Type derived from the filename extension; size humanised by the real mapper.
    // "PDF" appears in the rail meta and the document header.
    const typeEls = screen.getAllByText("PDF");
    expect(typeEls.length).toBeGreaterThan(0);
    expect(screen.getByText("1,2 Mo")).not.toBeNull();
    // "Prête" appears in the toolbar badge and the document header dl.
    const statusEls = screen.getAllByText("Prête");
    expect(statusEls.length).toBeGreaterThan(0);
  });

  it("renders the real normalized markdown content for the document", async () => {
    vi.mocked(getCaseDocumentContent).mockResolvedValue({
      documentId: "doc-1",
      format: "markdown",
      content: "# Assignation\n\nClause de confidentialité.",
      truncated: false,
    });
    renderReader("doc-1");
    await showIndexedText();
    // The 2-pane layout renders the doc name in several places (rail, toolbar, h1).
    const nameEls = await screen.findAllByText("assignation.pdf");
    expect(nameEls.length).toBeGreaterThan(0);
    expect(
      await screen.findByText(/Clause de confidentialité\./),
    ).not.toBeNull();
    expect(getCaseDocumentContent).toHaveBeenCalledWith("uuid-1", "doc-1");
  });

  it("notes when the content preview is truncated", async () => {
    vi.mocked(getCaseDocumentContent).mockResolvedValue({
      documentId: "doc-1",
      format: "markdown",
      content: "Début du document très long",
      truncated: true,
    });
    renderReader("doc-1");
    await showIndexedText();
    expect(await screen.findByText(/Aperçu tronqué/)).not.toBeNull();
  });

  it("pièce prête sans aperçu : texte d'attente et bouton Préparer l'aperçu", async () => {
    renderReader("doc-1");
    await showIndexedText();
    expect(await screen.findByText("Aperçu en cours de préparation")).not.toBeNull();
    expect(
      screen.getByText("Cette pièce est prête pour l'assistant, mais son texte n'est pas encore affichable."),
    ).not.toBeNull();
    expect(screen.getByRole("button", { name: "Préparer l'aperçu" })).not.toBeNull();
  });

  it("Préparer l'aperçu : relance réellement la préparation et le dit honnêtement", async () => {
    vi.mocked(retryCaseDocument).mockResolvedValue({ requeued: true });
    renderReader("doc-1");
    await showIndexedText();
    fireEvent.click(await screen.findByRole("button", { name: "Préparer l'aperçu" }));
    await waitFor(() => expect(retryCaseDocument).toHaveBeenCalledWith("uuid-1", "doc-1"));
    expect(await screen.findByText(/Préparation de l'aperçu lancée/)).not.toBeNull();
  });

  it("Préparer l'aperçu : message d'échec quand rien n'a été relancé", async () => {
    vi.mocked(retryCaseDocument).mockResolvedValue({ requeued: false });
    renderReader("doc-1");
    await showIndexedText();
    fireEvent.click(await screen.findByRole("button", { name: "Préparer l'aperçu" }));
    expect(await screen.findByText(/Impossible de préparer l'aperçu/)).not.toBeNull();
  });

  it("pièce sans texte lisible : le dit, jamais « prête », pas de relance en boucle", async () => {
    vi.mocked(listCaseDocuments).mockResolvedValue({ data: [{ ...DOC, chunk_count: 0 }] });
    vi.mocked(getCaseDocumentContent).mockResolvedValue({
      documentId: "doc-1",
      format: "markdown",
      content: "# assignation.pdf\n\n",
      truncated: false,
    });
    renderReader("doc-1");
    await showIndexedText();
    expect((await screen.findAllByText("Aucun texte lisible")).length).toBeGreaterThan(0);
    expect(
      screen.getByText("Cette pièce ne contient pas de texte lisible (document scanné ?). L'assistant ne peut pas la lire."),
    ).not.toBeNull();
    expect(screen.queryByText("Prête")).toBeNull();
    expect(screen.queryByText(/prête pour l'assistant/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Préparer l'aperçu" })).toBeNull();
  });

  it("shows an honest empty state when no normalized content is available", async () => {
    vi.mocked(listCaseDocuments).mockResolvedValue({ data: [{ ...DOC, status: "converting" }] });
    vi.mocked(getCaseDocumentContent).mockResolvedValue({
      documentId: "doc-1",
      format: "markdown",
      content: "",
      truncated: false,
    });
    renderReader("doc-1");
    await showIndexedText();
    expect(await screen.findByText("Aperçu indisponible pour ce document")).not.toBeNull();
  });

  it("shows a not-found state when the docId is not in the case", async () => {
    renderReader("missing");
    expect(await screen.findByText("Document introuvable")).not.toBeNull();
  });

  it("le lecteur surligne le passage de ?passage= et n'affiche aucune table de pièces", async () => {
    vi.mocked(getCaseDocumentContent).mockResolvedValue({
      documentId: "doc-1",
      format: "markdown",
      content: "Le salarié demande pour les   faits suivants une indemnité.",
      truncated: false,
    });
    const { container } = renderReader("doc-1", "?passage=pour%20les%20faits");
    const mark = await waitFor(() => {
      const m = container.querySelector("mark");
      expect(m).not.toBeNull();
      return m as HTMLElement;
    });
    expect(mark.textContent).toBe("pour les   faits");
    expect(mark.className).toContain("bg-warning/20");
    expect(container.querySelector("table")).toBeNull();
  });

  it("surligne un extrait de chat issu du Markdown et l'amène à l'écran", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    vi.mocked(getCaseDocumentContent).mockResolvedValue({
      documentId: "doc-1",
      format: "markdown",
      content: "## Attestation\n\nJe soussigné, **Paul Leroy**, certifie que…",
      truncated: false,
    });
    const { container } = renderReader("doc-1", `?passage=${encodeURIComponent("Attestation Je soussigné, Paul Leroy, certifie")}`);
    await waitFor(() => expect(container.querySelector("mark")).not.toBeNull());
    expect(container.querySelector("mark")!.textContent).toContain("Attestation");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it("liste des pièces arrivée après le texte : le passage est quand même amené à l'écran", async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    let releaseList: (v: { data: (typeof DOC)[] }) => void = () => {};
    vi.mocked(listCaseDocuments).mockReturnValue(new Promise((resolve) => (releaseList = resolve)));
    vi.mocked(getCaseDocumentContent).mockResolvedValue({
      documentId: "doc-1",
      format: "markdown",
      content: "Le salarié demande pour les faits suivants une indemnité.",
      truncated: false,
    });
    const { container } = renderReader("doc-1", "?passage=pour%20les%20faits");
    await waitFor(() => expect(getCaseDocumentContent).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container.querySelector("mark")).toBeNull();
    releaseList({ data: [DOC] });
    await waitFor(() => expect(container.querySelector("mark")).not.toBeNull());
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it("le surlignage garde la couleur du texte du thème (lisible en mode sombre)", async () => {
    vi.mocked(getCaseDocumentContent).mockResolvedValue({
      documentId: "doc-1",
      format: "markdown",
      content: "Le salarié demande pour les faits suivants une indemnité.",
      truncated: false,
    });
    const { container } = renderReader("doc-1", "?passage=pour%20les%20faits");
    const mark = await waitFor(() => {
      const m = container.querySelector("mark");
      expect(m).not.toBeNull();
      return m as HTMLElement;
    });
    expect(mark.className).toContain("text-foreground");
  });

  it("annonce un passage introuvable sans surligner", async () => {
    vi.mocked(getCaseDocumentContent).mockResolvedValue({
      documentId: "doc-1",
      format: "markdown",
      content: "Un tout autre texte sans rapport.",
      truncated: false,
    });
    const { container } = renderReader("doc-1", `?passage=${encodeURIComponent("phrase totalement absente")}`);
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Passage cité introuvable dans cette version de la pièce.");
    expect(container.querySelector("mark")).toBeNull();
    expect(screen.getByText("Un tout autre texte sans rapport.")).not.toBeNull();
  });
});
