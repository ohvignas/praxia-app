import { describe, expect, it } from "vitest";
import { compactedPlainToDialogue } from "../../../src/api/v1/praxia/agent/compaction/model-messages";

describe("compactedPlainToDialogue", () => {
  it("remonte les blocs system et garde user/assistant", () => {
    const out = compactedPlainToDialogue([
      { role: "system", content: "<resume>foo</resume>" },
      { role: "user", content: "Question ?" },
      { role: "assistant", content: "Réponse." },
    ]);
    expect(out.systemBlocks).toEqual(["<resume>foo</resume>"]);
    expect(out.dialogue).toEqual([
      { role: "user", content: "Question ?" },
      { role: "assistant", content: "Réponse." },
    ]);
  });

  it("fusionne un message tool dans l'assistant précédent (évite ModelMessage[] invalide)", () => {
    const out = compactedPlainToDialogue([
      { role: "user", content: "Cherche un article." },
      { role: "assistant", content: "[appel outil chercher_bibliotheque_juridique]" },
      { role: "tool", content: "[outil chercher_bibliotheque_juridique -> {count:1}]" },
      { role: "assistant", content: "Voici la réponse fondée sur le pack." },
    ]);
    expect(out.dialogue).toEqual([
      { role: "user", content: "Cherche un article." },
      {
        role: "assistant",
        content:
          "[appel outil chercher_bibliotheque_juridique]\n[outil chercher_bibliotheque_juridique -> {count:1}]",
      },
      { role: "assistant", content: "Voici la réponse fondée sur le pack." },
    ]);
  });
});
