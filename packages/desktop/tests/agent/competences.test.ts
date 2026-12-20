import { describe, it, expect } from "vitest";
import {
  competenceById,
  competenceInstruction,
} from "../../renderer/lib/agent/competences";

describe("competences", () => {
  it("competenceById retourne la compétence connue", () => {
    const c = competenceById("veille");
    expect(c).not.toBeNull();
    expect(c?.id).toBe("veille");
    expect(c?.label).toBe("Veille juridique");
  });

  it("competenceById(null) ou inconnue → null", () => {
    expect(competenceById(null)).toBeNull();
    expect(competenceById("inexistante")).toBeNull();
  });

  it("competenceInstruction expose les instructions de la compétence", () => {
    expect(competenceInstruction("veille")).toMatch(/VEILLE/);
    expect(competenceInstruction(null)).toBe("");
  });

  it("une compétence porte les capacités qu'elle active", () => {
    expect(competenceById("veille")?.capabilities.webSearch).toBe(true);
    expect(competenceById("analyse")?.capabilities.deepResearch).toBe(true);
  });
});
