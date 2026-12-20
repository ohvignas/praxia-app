import { describe, it, expect, beforeEach } from "vitest";
import { MODE_INSTRUCTION, modeInstructionFor } from "../composer-prefs";
beforeEach(() => localStorage.clear());
describe("MODE_INSTRUCTION (contrôle du reasoning)", () => {
  it("concis et standard coupent le reasoning (/no_think)", () => {
    expect(MODE_INSTRUCTION.concis).toContain("/no_think");
    expect(MODE_INSTRUCTION.standard).toContain("/no_think");
  });
  it("approfondi garde le reasoning (pas de /no_think)", () => {
    expect(MODE_INSTRUCTION.approfondi).not.toContain("/no_think");
  });
});
describe("persistance du mode", () => {
  it("le mode choisi est écrit dans localStorage", async () => {
    const { useComposerPrefs } = await import("../composer-prefs");
    useComposerPrefs.getState().setMode("concis");
    expect(JSON.stringify(localStorage)).toContain("concis");
  });
});

describe("modeInstructionFor (B12 : /no_think réservé aux qwen locaux)", () => {
  it("qwen local : /no_think conservé", () => {
    expect(modeInstructionFor("standard", { online: false, localModelId: "qwen3.5:4b" })).toMatch(/^\/no_think\n/);
  });
  it("gemma local : pas de /no_think, le style reste", () => {
    const t = modeInstructionFor("concis", { online: false, localModelId: "gemma4:12b" });
    expect(t).not.toContain("/no_think");
    expect(t).toMatch(/^Style de réponse : CONCIS/);
  });
  it("modèle en ligne : pas de /no_think, même si le modèle local est un qwen", () => {
    expect(modeInstructionFor("standard", { online: true, localModelId: "qwen3.5:4b" })).toBe("Style de réponse : standard.");
  });
  it("modèle local inconnu : pas de /no_think", () => {
    expect(modeInstructionFor("standard", { online: false, localModelId: undefined })).not.toContain("/no_think");
  });
  it("Approfondi inchangé", () => {
    expect(modeInstructionFor("approfondi", { online: false, localModelId: "qwen3.5:4b" })).toBe(MODE_INSTRUCTION.approfondi);
  });
});
