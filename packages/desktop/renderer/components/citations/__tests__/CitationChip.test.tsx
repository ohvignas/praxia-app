import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { CitationChip } from "../CitationChip";

afterEach(() => cleanup());

describe("CitationChip — contenance dans une colonne étroite", () => {
  it("la pastille ne dépasse pas la largeur de son conteneur et tronque le libellé", () => {
    render(<CitationChip label="lettre-licenciement.txt" />);
    const chip = screen.getByRole("button", { name: "Ouvrir la pièce lettre-licenciement.txt" });
    expect(chip.className).toContain("max-w-[min(220px,100%)]");
    expect(screen.getByText("lettre-licenciement.txt").className).toContain("truncate");
  });
});
