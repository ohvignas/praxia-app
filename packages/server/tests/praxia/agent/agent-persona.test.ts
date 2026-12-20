import { describe, it, expect } from "vitest";
import { agentSystemFor } from "../../../src/api/v1/praxia/agent/agent-persona";

describe("agentSystemFor", () => {
  it("def null → baseSystem inchangé", () => {
    expect(agentSystemFor(null, "PROMPT_BASE")).toBe("PROMPT_BASE");
  });

  it("def → préfixe avec le nom de l'agent et son system_prompt", () => {
    const out = agentSystemFor(
      { name: "Rédacteur d'actes", system_prompt: "Tu rédiges des actes formels." },
      "PROMPT_BASE",
    );
    expect(out).toContain("PROMPT_BASE");
    expect(out).toContain("Rédacteur d'actes");
    expect(out).toContain("Tu rédiges des actes formels.");
  });
});
