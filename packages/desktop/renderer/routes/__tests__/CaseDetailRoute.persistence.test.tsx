import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useEffect } from "react";
import { CaseDetailRoute } from "../CaseDetailRoute";
import { OverviewTab } from "../case-detail/OverviewTab";
import { PiecesTab } from "../case-detail/PiecesTab";
import type * as CasesApi from "@/lib/api/cases";
import type { CaseDto, CaseDocumentDto } from "@/lib/api/cases";

// Hoist-safe mount counter — vi.mock factories are hoisted before variable
// declarations, so we use vi.hoisted() to avoid the TDZ error.
const mountState = vi.hoisted(() => ({ count: 0 }));

vi.mock("../case-detail/CaseAssistantSurface", () => ({
  CaseAssistantSurface: () => {
    // useEffect [] → +1 par montage uniquement (pas par re-render / masquage CSS).
    useEffect(() => {
      mountState.count += 1;
    }, []);
    return <div data-testid="assistant-surface">Praxia</div>;
  },
}));

vi.mock("@/lib/api/cases", async () => {
  const actual = await vi.importActual<typeof CasesApi>("@/lib/api/cases");
  return { ...actual, getCase: vi.fn(), listCaseDocuments: vi.fn(), getCaseDocumentContent: vi.fn(), listCases: vi.fn() };
});
vi.mock("@/lib/api/caseGenerations", () => ({ listCaseGenerations: () => Promise.resolve({ data: [] }), putCaseGeneration: () => Promise.resolve({}) }));
vi.mock("@/lib/api/caseTasks", () => ({ listTasks: vi.fn().mockResolvedValue({ data: [] }), createTask: vi.fn(), setTaskDone: vi.fn(), deleteTask: vi.fn() }));
vi.mock("@/lib/api/caseDeadlines", () => ({ listDeadlines: vi.fn().mockResolvedValue({ data: [] }), createDeadline: vi.fn(), deleteDeadline: vi.fn() }));

import { getCase, listCaseDocuments, getCaseDocumentContent, listCases } from "@/lib/api/cases";

const CASE: CaseDto = {
  id: "uuid-1", reference: "DOSS-4521", client_name: "Rousseau, Jean", matter: "Civil · Contentieux",
  sensitivity: "high", jurisdiction_id: "TGI Paris", created_at: "2026-05-01T10:00:00Z", pieces_count: 0,
};
const DOC: CaseDocumentDto = {
  id: "doc-1", case_id: "uuid-1", name: "Piece.pdf", size_bytes: 1, sha256: "a", status: "indexed",
  created_at: "2026-05-14T10:00:00Z", source_root_name: "r", source_relative_path: "Piece.pdf",
  normalized_path: null, normalization_engine: null, metadata_path: null, error: null, indexed_at: null,
};

beforeEach(() => {
  mountState.count = 0;
  vi.mocked(getCase).mockResolvedValue(CASE);
  vi.mocked(listCaseDocuments).mockResolvedValue({ data: [DOC] });
  vi.mocked(getCaseDocumentContent).mockResolvedValue({ documentId: "doc-1", format: "markdown", content: "", truncated: false });
  vi.mocked(listCases).mockResolvedValue({ data: [], next_cursor: null });
});
afterEach(() => cleanup());

function renderTree(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/cases/:id" element={<CaseDetailRoute />}>
          <Route index element={<OverviewTab />} />
          <Route path="pieces" element={<PiecesTab />} />
          <Route path="assistant" element={null} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe("CaseDetailRoute — persistance de l'assistant au switch d'onglet", () => {
  it("ne remonte PAS la surface assistant lors d'un aller-retour d'onglet", async () => {
    const { findByTestId, getByText } = renderTree("/cases/uuid-1/assistant");
    await findByTestId("assistant-surface"); // montée au 1er passage
    expect(mountState.count).toBe(1);

    fireEvent.click(getByText("Pièces")); // quitte l'onglet Assistant
    await waitFor(() => expect(getByText("Importer")).toBeTruthy());
    // Toujours montée (masquée en CSS), pas démontée :
    expect(mountState.count).toBe(1);

    fireEvent.click(getByText("Assistant")); // revient
    await findByTestId("assistant-surface");
    expect(mountState.count).toBe(1); // ← AVANT le fix : 2 (remontée). APRÈS : 1.
  });

  it("garde une seule CaseAssistantSurface au switch Assistant → Pièces", async () => {
    const { findByTestId, getByText, queryAllByTestId } = renderTree("/cases/uuid-1/assistant");
    await findByTestId("assistant-surface");
    expect(queryAllByTestId("assistant-surface")).toHaveLength(1);
    expect(mountState.count).toBe(1);

    fireEvent.click(getByText("Pièces"));
    await waitFor(() => expect(getByText("Importer")).toBeTruthy());
    expect(queryAllByTestId("assistant-surface")).toHaveLength(1);
    expect(mountState.count).toBe(1);
  });

  it("ne monte PAS la surface tant qu'on n'a jamais ouvert l'onglet Assistant", async () => {
    const { findAllByText } = renderTree("/cases/uuid-1"); // overview
    await findAllByText("Rousseau, Jean");
    expect(mountState.count).toBe(0); // lazy : aucun runtime agent monté inutilement
  });
});
