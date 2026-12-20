import { describe, it, expect, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { FileText } from "lucide-react";
import { DocumentReaderRoute } from "../DocumentReaderRoute";

const doc = vi.hoisted(() => ({ name: "note.md", type: "MD" }));
vi.mock("@/hooks/useCaseDocuments", () => ({
  useCaseDocuments: () => ({
    data: [
      {
        docId: "d1",
        name: doc.name,
        type: doc.type,
        volume: "1 Ko",
        indexedAt: "i",
        category: { tone: "success", icon: FileText, label: "Indexé" },
      },
    ],
    loading: false,
    error: null,
  }),
}));
vi.mock("@/lib/api/cases", () => ({
  getCaseDocumentContent: vi
    .fn()
    .mockResolvedValue({ documentId: "d1", format: "markdown", content: "# Titre\n\nCorps.", truncated: false }),
}));

describe("DocumentReaderRoute markdown", () => {
  it("renders a markdown heading as an <h1>, not raw '#'", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/cases/c1/pieces/d1"]}>
        <Routes>
          <Route path="/cases/:id/pieces/:docId" element={<DocumentReaderRoute />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => {
      const headings = Array.from(container.querySelectorAll("h1"));
      const titreHeading = headings.find((h) => h.textContent?.includes("Titre"));
      expect(titreHeading).toBeTruthy();
    });
    expect(container.textContent).not.toContain("# Titre");
  });

  it("UX-16 : une pièce .txt garde ses retours à la ligne (white-space: pre-wrap)", async () => {
    doc.name = "convocation.txt";
    doc.type = "TXT";
    try {
      const { container } = render(
        <MemoryRouter initialEntries={["/cases/c1/pieces/d1"]}>
          <Routes>
            <Route path="/cases/:id/pieces/:docId" element={<DocumentReaderRoute />} />
          </Routes>
        </MemoryRouter>,
      );
      await waitFor(() => expect(container.textContent).toContain("Corps."));
      const body = Array.from(container.querySelectorAll("div")).find((d) => d.className.includes("text-[13.5px]"));
      expect(body?.className).toContain("[&_p]:whitespace-pre-wrap");
    } finally {
      doc.name = "note.md";
      doc.type = "MD";
    }
  });

  it("une pièce markdown n'est pas en pre-wrap", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/cases/c1/pieces/d1"]}>
        <Routes>
          <Route path="/cases/:id/pieces/:docId" element={<DocumentReaderRoute />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(container.textContent).toContain("Corps."));
    const body = Array.from(container.querySelectorAll("div")).find((d) => d.className.includes("text-[13.5px]"));
    expect(body?.className).not.toContain("whitespace-pre-wrap");
  });
});
