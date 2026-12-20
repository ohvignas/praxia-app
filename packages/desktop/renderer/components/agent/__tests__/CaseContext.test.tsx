import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

const seen: string[] = [];
vi.mock("@assistant-ui/react", () => ({
  useAssistantInstructions: (text: string) => {
    seen.push(text);
  },
}));

import { CaseContext } from "../CaseContext";

describe("CaseContext", () => {
  it("injecte réf, étape, client, noms de pièces — pas d'id technique", () => {
    seen.length = 0;
    render(
      <CaseContext
        reference="AFF-2026-0001"
        clientName="Dupont"
        matter="Licenciement"
        stageLabel="Instruction"
        pieceNames={["Contrat.pdf"]}
        piecesCount={1}
        clientDetail={{
          kind: "person",
          contact: null,
          phone: "0600000000",
          email: "d@x.fr",
          city: "Lyon",
          notes: null,
        }}
      />,
    );
    const text = seen.join("\n");
    expect(text).toContain("AFF-2026-0001");
    expect(text).toContain("Instruction");
    expect(text).toContain("Contrat.pdf");
    expect(text).toContain("0600000000");
    expect(text).not.toMatch(/seed-case/);
  });

  it("dit 0 pièce et client sans fiche", () => {
    seen.length = 0;
    render(
      <CaseContext
        reference="AFF-2026-0002"
        clientName="X"
        matter="Y"
        stageLabel="Ouverture"
        pieceNames={[]}
        piecesCount={0}
        clientDetail={null}
      />,
    );
    expect(seen.join("\n")).toMatch(/0 pièce/i);
    expect(seen.join("\n")).toMatch(/client inconnu|inconnu/i);
  });

  it("plafonne les noms de pièces à 12 et indique le reste", () => {
    seen.length = 0;
    const names = Array.from({ length: 13 }, (_, i) => `Piece-${i + 1}.pdf`);
    render(
      <CaseContext
        reference="AFF-2026-0003"
        clientName="X"
        matter="Y"
        stageLabel="Ouverture"
        pieceNames={names}
        piecesCount={13}
        clientDetail={null}
      />,
    );
    const text = seen.join("\n");
    expect(text).toContain("Piece-1.pdf");
    expect(text).toContain("Piece-12.pdf");
    expect(text).toContain("(+1)");
    expect(text).not.toContain("Piece-13.pdf");
  });
});
