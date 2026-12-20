import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { CaseDetailRoute } from "../CaseDetailRoute";
import { OverviewTab } from "../case-detail/OverviewTab";
import { PiecesTab } from "../case-detail/PiecesTab";
import { ConclusionsTab } from "../case-detail/ConclusionsTab";
import { ConformityTab } from "../case-detail/ConformityTab";
import { DocumentReaderRoute } from "../case-detail/DocumentReaderRoute";
import { CasesRoute } from "../CasesRoute";
import type { CaseDto, CaseDocumentDto } from "@/lib/api/cases";
import type * as CasesApi from "@/lib/api/cases";
import type * as ApiClient from "@/lib/api/client";
import type * as ClientsApi from "@/lib/api/clients";

// Mock only the network-calling functions; keep the pure mappers real.
vi.mock("@/lib/api/cases", async () => {
  const actual = await vi.importActual<typeof CasesApi>("@/lib/api/cases");
  return {
    ...actual,
    getCase: vi.fn(),
    listCaseDocuments: vi.fn(),
    getCaseDocumentContent: vi.fn(),
    listCases: vi.fn(),
  };
});

// Mock tasks and deadlines so OverviewTab doesn't hit the network.
vi.mock("@/lib/api/caseGenerations", () => ({ listCaseGenerations: () => Promise.resolve({ data: [] }), putCaseGeneration: () => Promise.resolve({}) }));
vi.mock("@/lib/api/caseTasks", () => ({
  listTasks: vi.fn().mockResolvedValue({ data: [] }),
  createTask: vi.fn(),
  setTaskDone: vi.fn(),
  deleteTask: vi.fn(),
}));

vi.mock("@/lib/api/caseDeadlines", () => ({
  listDeadlines: vi.fn().mockResolvedValue({ data: [] }),
  createDeadline: vi.fn(),
  deleteDeadline: vi.fn(),
}));

vi.mock("@/lib/api/clients", async () => {
  const actual = await vi.importActual<typeof ClientsApi>("@/lib/api/clients");
  return { ...actual, getClient: vi.fn() };
});

import { getClient } from "@/lib/api/clients";
import {
  getCase,
  getCaseDocumentContent,
  listCaseDocuments,
  listCases,
} from "@/lib/api/cases";

const CASE: CaseDto = {
  id: "uuid-1",
  reference: "DOSS-4521",
  client_name: "Rousseau, Jean",
  matter: "Civil · Contentieux",
  sensitivity: "high",
  jurisdiction_id: "TGI Paris",
  created_at: "2026-05-01T10:00:00Z",
  pieces_count: 0,
};

const DOC: CaseDocumentDto = {
  id: "doc-memoire",
  case_id: "uuid-1",
  name: "Memoire-en-defense.pdf",
  size_bytes: 1_258_291,
  sha256: "abc",
  status: "indexed",
  created_at: "2026-05-14T10:00:00Z",
  source_root_name: "root",
  source_relative_path: "Memoire-en-defense.pdf",
  normalized_path: null,
  normalization_engine: null,
  metadata_path: null,
  error: null,
  indexed_at: null,
};

beforeEach(() => {
  vi.mocked(getClient).mockReset();
  vi.mocked(getCase).mockResolvedValue(CASE);
  vi.mocked(listCaseDocuments).mockResolvedValue({ data: [DOC] });
  vi.mocked(getCaseDocumentContent).mockResolvedValue({
    documentId: "doc-memoire",
    format: "markdown",
    content: "",
    truncated: false,
  });
  vi.mocked(listCases).mockResolvedValue({ data: [], next_cursor: null });
});

afterEach(() => {
  // This suite does not enable testing-library auto-cleanup (no globals:true),
  // so unmount + clear the DOM between tests to avoid cross-test leakage.
  cleanup();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/cases" element={<CasesRoute />} />
        <Route path="/cases/:id" element={<CaseDetailRoute />}>
          <Route index element={<OverviewTab />} />
          <Route path="pieces" element={<PiecesTab />} />
          <Route path="pieces/:docId" element={<DocumentReaderRoute />} />
          <Route path="conclusions" element={<ConclusionsTab />} />
          <Route path="assistant" element={null} />
          <Route path="conformity" element={<ConformityTab />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("CaseDetailRoute", () => {
  it("renders the case title (client name) from the backend", async () => {
    const { findAllByText } = renderAt("/cases/DOSS-4521");
    expect((await findAllByText("Rousseau, Jean")).length).toBeGreaterThan(0);
  });

  it("renders the case ref as monospace code", async () => {
    const { findAllByText } = renderAt("/cases/DOSS-4521");
    expect((await findAllByText("DOSS-4521")).length).toBeGreaterThan(0);
  });

  it("renders the matter text", async () => {
    const { findAllByText } = renderAt("/cases/DOSS-4521");
    expect((await findAllByText("Civil · Contentieux")).length).toBeGreaterThan(0);
  });

  it("renders all 7 tab labels", async () => {
    const { findAllByText, getAllByText } = renderAt("/cases/DOSS-4521");
    expect((await findAllByText("Vue d'ensemble")).length).toBeGreaterThan(0);
    expect(getAllByText("Pièces").length).toBeGreaterThan(0);
    expect(getAllByText("Notes").length).toBeGreaterThan(0);
    expect(getAllByText("Conclusions").length).toBeGreaterThan(0);
    expect(getAllByText("Temps & honoraires").length).toBeGreaterThan(0);
    expect(getAllByText("Assistant").length).toBeGreaterThan(0);
    expect(getAllByText("Conformité").length).toBeGreaterThan(0);
  });

  it("shows the Parties & juridiction card on the overview", async () => {
    const { findAllByText } = renderAt("/cases/DOSS-4521");
    expect((await findAllByText("Parties & juridiction")).length).toBeGreaterThan(0);
  });

  const KYC_CLIENT = {
    id: "cl-1",
    cabinet_id: "cab-1",
    name: "Rousseau, Jean",
    kind: "person" as const,
    contact: null,
    phone: null,
    emails: [],
    address_line: null,
    postal_code: null,
    city: null,
    siret: null,
    notes: null,
    kyc_id_type: null,
    kyc_id_reference: null,
    kyc_verified_at: null,
    kyc_verified_by: null,
    kyc_beneficial_owner: null,
    kyc_risk: null,
    kyc_notes: null,
    created_at: "2026-01-15T10:00:00.000Z",
  };

  it("vue d'ensemble : badge « Identité à vérifier » si le client lié n'est pas vérifié", async () => {
    vi.mocked(getCase).mockResolvedValue({ ...CASE, client_id: "cl-1" });
    vi.mocked(getClient).mockResolvedValue({ client: KYC_CLIENT, affaires: [] });
    const { findByText } = renderAt("/cases/DOSS-4521");
    expect(await findByText("Identité à vérifier")).toBeTruthy();
  });

  it("vue d'ensemble : pas de badge si le client est vérifié", async () => {
    vi.mocked(getCase).mockResolvedValue({ ...CASE, client_id: "cl-1" });
    vi.mocked(getClient).mockResolvedValue({ client: { ...KYC_CLIENT, kyc_verified_at: "2026-11-14" }, affaires: [] });
    const { findAllByText, queryByText } = renderAt("/cases/DOSS-4521");
    await findAllByText("Parties & juridiction");
    await waitFor(() => expect(getClient).toHaveBeenCalledWith("cl-1"));
    expect(queryByText("Identité à vérifier")).toBeNull();
  });

  it("vue d'ensemble : sans client lié, ni badge ni requête client", async () => {
    const { findAllByText, queryByText } = renderAt("/cases/DOSS-4521");
    await findAllByText("Parties & juridiction");
    expect(queryByText("Identité à vérifier")).toBeNull();
    expect(getClient).not.toHaveBeenCalled();
  });

  it("Vue d'ensemble : ligne « Conflits d'intérêts » avec la trace du contrôle fait à la création", async () => {
    vi.mocked(getCase).mockResolvedValue({
      ...CASE,
      conflict_checked_at: "2026-11-14T10:00:00Z",
      conflict_hits: [{ kind: "partie_adverse", label: "SARL Martin", caseId: "c-2", caseReference: "AFF-2" }],
    });
    const { findAllByText, getByText } = renderAt("/cases/DOSS-4521");
    await findAllByText("Parties & juridiction");
    const term = getByText("Conflits d'intérêts");
    expect(term.nextElementSibling?.textContent).toBe(
      "Contrôle fait à la création, le 14 novembre 2026 : affaire créée malgré 1 conflit possible signalé.",
    );
  });

  it("Vue d'ensemble : affaire sans contrôle enregistré, la ligne le dit", async () => {
    const { findAllByText, getByText } = renderAt("/cases/DOSS-4521");
    await findAllByText("Parties & juridiction");
    expect(getByText("Conflits d'intérêts").nextElementSibling?.textContent).toBe(
      "Aucun contrôle des conflits enregistré à la création de l'affaire.",
    );
  });

  it("Vue d'ensemble : plus de « Sensibilité », stat Conclusions", async () => {
    const { findAllByText, queryByText, getAllByText } = renderAt("/cases/DOSS-4521");
    await findAllByText("Parties & juridiction");
    expect(queryByText("Sensibilité")).toBeNull();
    expect(getAllByText("Aucun").length).toBeGreaterThan(0);
  });

  it("la matière n'est pas répétée dans la carte Parties & juridiction", async () => {
    const { findAllByText, queryByText } = renderAt("/cases/DOSS-4521");
    await findAllByText("Parties & juridiction");
    expect(queryByText("Matière")).toBeNull();
    expect(queryByText("Partie représentée")).not.toBeNull();
  });

  it("Renseigner ouvre la modification de l'affaire quand une valeur manque", async () => {
    const { findAllByText, getAllByRole, getByLabelText } = renderAt("/cases/DOSS-4521");
    await findAllByText("Parties & juridiction");
    fireEvent.click(getAllByRole("button", { name: "Renseigner" })[0]!);
    expect(getByLabelText("Modifier l'affaire")).toBeTruthy();
  });

  it("shows real analysis cards with Générer CTA when no cache exists", async () => {
    const { findAllByText, getAllByText } = renderAt("/cases/DOSS-4521");
    expect((await findAllByText("Synthèse de l'affaire")).length).toBeGreaterThan(0);
    // "Générer" CTA shown instead of placeholder — real feature, not a mock.
    expect(getAllByText("Générer").length).toBeGreaterThan(0);
  });

  it("renders the Importer button at /cases/:id/pieces", async () => {
    const { findAllByText } = renderAt("/cases/DOSS-4521/pieces");
    expect((await findAllByText("Importer")).length).toBeGreaterThan(0);
  });

  it("renders the pieces search input at /cases/:id/pieces", async () => {
    const { findAllByPlaceholderText } = renderAt("/cases/DOSS-4521/pieces");
    expect((await findAllByPlaceholderText("Rechercher dans les pièces…")).length).toBeGreaterThan(0);
  });

  it("renders the real document name from the backend at /cases/:id/pieces", async () => {
    const { findAllByText } = renderAt("/cases/DOSS-4521/pieces");
    expect((await findAllByText("Memoire-en-defense.pdf")).length).toBeGreaterThan(0);
  });

  it("renders a real 'Toutes (N)' label reflecting the document count", async () => {
    const { findAllByText } = renderAt("/cases/DOSS-4521/pieces");
    expect((await findAllByText("Toutes (1)")).length).toBeGreaterThan(0);
  });

  it("shows an 'Aucune pièce' empty-state when there are no documents", async () => {
    vi.mocked(listCaseDocuments).mockResolvedValue({ data: [] });
    const { findAllByText } = renderAt("/cases/DOSS-4521/pieces");
    expect((await findAllByText("Aucune pièce")).length).toBeGreaterThan(0);
  });

  // Assistant tab = agent Praxia (header rendu immédiatement, sans réseau).
  it("renders the Praxia agent assistant at /cases/:id/assistant", async () => {
    const { findAllByText } = renderAt("/cases/DOSS-4521/assistant");
    expect((await findAllByText("Praxia")).length).toBeGreaterThan(0);
  });

  // DocumentReader resolves the real document from the case's document list.
  it("renders the real document name at /cases/:id/pieces/:docId", async () => {
    const { findAllByText } = renderAt("/cases/uuid-1/pieces/doc-memoire");
    expect((await findAllByText("Memoire-en-defense.pdf")).length).toBeGreaterThan(0);
  });

  it("renders the real normalized content in the document reader", async () => {
    vi.mocked(getCaseDocumentContent).mockResolvedValue({
      documentId: "doc-memoire",
      format: "markdown",
      content: "# Mémoire\n\nContenu réel extrait.",
      truncated: false,
    });
    const { findAllByText, findByText } = renderAt("/cases/uuid-1/pieces/doc-memoire");
    fireEvent.click(await findByText("Texte extrait")); // PDFs default to the PDF view
    expect((await findAllByText(/Contenu réel extrait\./)).length).toBeGreaterThan(0);
  });

  it("shows the preparing state when the document has no normalized content", async () => {
    const { findAllByText, findByText } = renderAt("/cases/uuid-1/pieces/doc-memoire");
    fireEvent.click(await findByText("Texte extrait"));
    expect(
      (await findAllByText("Aperçu en cours de préparation")).length,
    ).toBeGreaterThan(0);
  });

  it("redirects to /cases when the case is not found (404)", async () => {
    const { ApiError } = await vi.importActual<typeof ApiClient>("@/lib/api/client");
    vi.mocked(getCase).mockRejectedValue(new ApiError(404, "not found"));
    const { queryByText } = renderAt("/cases/missing");
    // After the redirect the case-detail header (with the client name) must not render.
    await waitFor(() => {
      expect(queryByText("Rousseau, Jean")).toBeNull();
    });
  });
});
