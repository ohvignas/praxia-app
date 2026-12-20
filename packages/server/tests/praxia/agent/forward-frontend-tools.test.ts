import { describe, it, expect } from "vitest";
import { forwardFrontendTools } from "../../../src/api/v1/praxia/agent/forward-frontend-tools";

describe("forwardFrontendTools", () => {
  it("retourne {} pour undefined ou vide", () => {
    expect(forwardFrontendTools(undefined)).toEqual({});
    expect(forwardFrontendTools({})).toEqual({});
  });
  it("convertit un schéma client en outil sans execute (inputSchema + description, pas d'execute)", () => {
    const out = forwardFrontendTools({
      ouvrir_dossier: {
        description: "Ouvre un dossier",
        parameters: { type: "object", properties: { caseId: { type: "string" } }, required: ["caseId"] },
      },
    });
    expect(Object.keys(out)).toEqual(["ouvrir_dossier"]);
    const tool = out.ouvrir_dossier as { description?: string; inputSchema?: unknown; execute?: unknown };
    expect(tool.description).toBe("Ouvre un dossier");
    expect(tool.inputSchema).toBeDefined();
    expect(tool.execute).toBeUndefined();
  });
  it("ignore les entrées malformées sans planter (donnée client non fiable)", () => {
    // tableau, null, primitives, entrée sans `parameters`, `parameters` non-objet
    expect(forwardFrontendTools([])).toEqual({});
    expect(forwardFrontendTools(null)).toEqual({});
    expect(forwardFrontendTools("nope")).toEqual({});
    expect(forwardFrontendTools({ a: null, b: "x", c: { description: "sans params" } })).toEqual({});
    expect(forwardFrontendTools({ d: { parameters: "pas un objet" }, e: { parameters: [1, 2] } })).toEqual({});
  });
  it("ne garde que les entrées valides quand certaines sont malformées", () => {
    const out = forwardFrontendTools({
      bad: { parameters: null },
      good: { parameters: { type: "object", properties: {} } },
    });
    expect(Object.keys(out)).toEqual(["good"]);
  });
});
