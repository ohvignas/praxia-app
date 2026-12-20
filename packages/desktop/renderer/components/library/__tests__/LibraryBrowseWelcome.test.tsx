import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { LibraryBrowseWelcome } from "../LibraryBrowseWelcome";
import { pushRecentArticle } from "@/lib/legal-library/recent-store";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("LibraryBrowseWelcome", () => {
  it("affiche les chiffres du pack et les derniers articles consultés cliquables", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            pack_version: "2026.06.12",
            computed_at: "x",
            total_documents: 1399189,
            documents_by_source_kind: { case_law: 716872, statute: 195434, regulation: 486883 },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    pushRecentArticle({ id: "doc-9", title: "Cass. 3e civ., 9 nov. 2017", citation: "16-24.066" });
    const onOpenArticle = vi.fn();
    render(<LibraryBrowseWelcome jurisdictionId="FR" onOpenArticle={onOpenArticle} />);
    // Intl.NumberFormat fr-FR sépare les milliers par espace insécable (étroite ou non).
    await waitFor(() => expect(screen.getByText(/716[\s\u202f\u00a0]872/)).toBeTruthy());
    fireEvent.click(screen.getByText("Cass. 3e civ., 9 nov. 2017"));
    expect(onOpenArticle).toHaveBeenCalledWith("doc-9");
  });

  it("sans récents : conseil de navigation, pas de section vide", () => {
    vi.spyOn(global, "fetch").mockResolvedValue(new Response("{}", { status: 404 }));
    render(<LibraryBrowseWelcome jurisdictionId="FR" onOpenArticle={() => {}} />);
    expect(screen.getByText(/sommaire/i)).toBeTruthy();
    expect(screen.queryByText(/derniers articles consultés/i)).toBeNull();
  });
});
