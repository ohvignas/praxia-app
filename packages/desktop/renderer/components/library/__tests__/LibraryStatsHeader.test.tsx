import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { LibraryStatsHeader } from "../LibraryStatsHeader";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mockStats() {
  vi.spyOn(global, "fetch").mockResolvedValue(
    new Response(
      JSON.stringify({
        data: {
          pack_version: "2026.06.12",
          computed_at: "2026-06-13T00:00:00Z",
          total_documents: 1399189,
          documents_by_source_kind: { case_law: 716872, statute: 195434, regulation: 486883 },
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );
}

describe("LibraryStatsHeader", () => {
  it("affiche le titre, le total formaté fr et les 3 familles", async () => {
    mockStats();
    render(<LibraryStatsHeader jurisdictionId="FR" />);
    expect(screen.getByRole("heading", { name: /bibliothèque juridique france/i })).toBeTruthy();
    // Intl.NumberFormat fr-FR sépare les milliers par espace insécable (étroite ou non).
    await waitFor(() => expect(screen.getByText(/1[\s\u202f\u00a0]399[\s\u202f\u00a0]189/)).toBeTruthy());
    expect(screen.getByText(/716[\s\u202f\u00a0]872/)).toBeTruthy(); // décisions
    expect(screen.getByText(/195[\s\u202f\u00a0]434/)).toBeTruthy(); // codes & lois
    expect(screen.getByText(/486[\s\u202f\u00a0]883/)).toBeTruthy(); // règlements
    expect(screen.getByText(/v2026\.06\.12/)).toBeTruthy();
  });

  it("reste utilisable sans stats (404) : titre seul, pas de cartes", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(new Response("{}", { status: 404 }));
    render(<LibraryStatsHeader jurisdictionId="FR" />);
    expect(screen.getByRole("heading", { name: /bibliothèque juridique france/i })).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("library-stat-card")).toBeNull());
  });
});
