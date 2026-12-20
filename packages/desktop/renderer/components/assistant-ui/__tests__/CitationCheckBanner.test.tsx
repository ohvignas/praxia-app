import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { CitationCheckBanner } from "../CitationCheckBanner";
import { readMaskedCounts } from "@/lib/agent/citation-check";

afterEach(() => cleanup());

const meta = (masked: unknown) => ({ custom: { citationCheck: { masked } } });

describe("readMaskedCounts", () => {
  it("lit les comptes", () => {
    expect(readMaskedCounts(meta({ article: 1, chiffre: 2, jurisprudence: 0 }))).toEqual({
      article: 1,
      chiffre: 2,
      jurisprudence: 0,
    });
  });

  it("tolère les métadonnées absentes, invalides ou à zéro", () => {
    expect(readMaskedCounts(undefined)).toBeNull();
    expect(readMaskedCounts({ custom: { citationCheck: { masked: "x" } } })).toBeNull();
    expect(readMaskedCounts(meta({ article: 0, chiffre: 0, jurisprudence: 0 }))).toBeNull();
    expect(readMaskedCounts(meta({ chiffre: -3, article: "2" }))).toBeNull();
  });
});

describe("CitationCheckBanner", () => {
  it("ne rend rien sans élément masqué", () => {
    const { container } = render(<CitationCheckBanner masked={null} />);
    expect(container.firstChild).toBeNull();
  });

  it("affiche les comptes par nature, jamais de valeur", () => {
    render(<CitationCheckBanner masked={{ article: 0, chiffre: 2, jurisprudence: 1 }} />);
    expect(screen.getByRole("status").textContent).toContain("Éléments masqués");
    expect(screen.getByText("2 chiffres ou taux")).toBeTruthy();
    expect(screen.getByText("1 arrêt")).toBeTruthy();
    expect(screen.queryByText(/article/)).toBeNull();
  });
});
