import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ConformityTab } from "../case-detail/ConformityTab";
import type * as ScoreApi from "@/lib/api/score";

vi.mock("@/lib/api/score", () => ({
  getScore: vi.fn(),
}));

import { getScore } from "@/lib/api/score";

const mockScore = (value: Partial<ScoreApi.ScoreDto>): ScoreApi.ScoreDto => ({
  score: 0,
  computed_at: "2026-05-30T10:00:00Z",
  period: "month",
  breakdown: {},
  ...value,
});

afterEach(() => {
  vi.clearAllMocks();
  cleanup();
});

describe("ConformityTab", () => {
  beforeEach(() => {
    vi.mocked(getScore).mockReset();
  });

  it("renders the real compliance score from /v1/score", async () => {
    vi.mocked(getScore).mockResolvedValue(mockScore({ score: 87, breakdown: { pii: 87 } }));
    render(<ConformityTab />);
    expect((await screen.findAllByText("87")).length).toBeGreaterThan(0);
    expect(screen.getByText("Score de conformité")).toBeTruthy();
  });

  it("renders breakdown sub-signals with friendly labels", async () => {
    vi.mocked(getScore).mockResolvedValue(
      mockScore({ score: 70, breakdown: { pii: 40, audit_chain: 30 } }),
    );
    render(<ConformityTab />);
    expect(await screen.findByText("Données personnelles (PII)")).toBeTruthy();
    expect(screen.getByText("Chaîne d'audit")).toBeTruthy();
    expect(screen.getByText("40")).toBeTruthy();
  });

  it("conformité non évaluée : aucun signal mesuré, jamais de score vert", async () => {
    vi.mocked(getScore).mockResolvedValue(
      mockScore({ score: 0, breakdown: { jurisdiction_coverage: 0 } }),
    );
    render(<ConformityTab />);
    expect(await screen.findByText("Conformité non évaluée")).toBeTruthy();
    expect(
      screen.getByText(
        "Ce contrôle vérifie la protection des données personnelles, le journal des actions et le blocage des envois vers Internet. Aucun contrôle n'a encore été mesuré pour ce cabinet.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("Score de conformité")).toBeNull();
  });

  it("shows an error state when the score endpoint fails", async () => {
    vi.mocked(getScore).mockRejectedValue(new TypeError("Failed to fetch"));
    render(<ConformityTab />);
    expect(await screen.findByText("Score de conformité indisponible")).toBeTruthy();
  });
});
