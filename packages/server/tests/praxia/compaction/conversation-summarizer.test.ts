import { describe, it, expect } from "vitest";
import { summarizeConversation } from "../../../src/api/v1/praxia/agent/compaction/conversation-summarizer.js";

function fakeLlm(capture: { prompt?: string }) {
  return {
    chat: (input: { model: string; messages: ReadonlyArray<{ role: string; content: string }> }) => {
      capture.prompt = input.messages.map((m) => `${m.role}:${m.content}`).join("\n");
      return Promise.resolve({ message: { content: "RÉSUMÉ STRUCTURÉ" } });
    },
  };
}

describe("summarizeConversation", () => {
  it("appelle le LLM et renvoie le texte du résumé (sans faits saillants absents)", async () => {
    const cap: { prompt?: string } = {};
    // Le message source ne contient aucun fait detectable (pas de montant, date ni reference)
    // -> le garde-faits ne modifie pas le resume
    const out = await summarizeConversation({
      llm: fakeLlm(cap),
      model: "qwen3.5:4b",
      previousSummary: null,
      messages: [{ role: "user", content: "Bonjour, dossier Dupont, discussion generale" }],
    });
    expect(out).toBe("RÉSUMÉ STRUCTURÉ");
    expect(cap.prompt).toContain("Dupont");
  });

  it("inclut le résumé précédent dans le prompt (résumé glissant)", async () => {
    const cap: { prompt?: string } = {};
    await summarizeConversation({
      llm: fakeLlm(cap),
      model: "qwen3.5:4b",
      previousSummary: "ANCIEN RÉSUMÉ",
      messages: [{ role: "assistant", content: "Réponse" }],
    });
    expect(cap.prompt).toContain("ANCIEN RÉSUMÉ");
  });

  it("renvoie une chaîne vide si le LLM renvoie du vide", async () => {
    const llm = { chat: () => Promise.resolve({ message: { content: "   " } }) };
    const out = await summarizeConversation({ llm, model: "m", previousSummary: null, messages: [{ role: "user", content: "x" }] });
    expect(out).toBe("");
  });

  it("re-injecte un montant absent du résumé dans une section Faits bruts", async () => {
    // Le LLM oublie le montant dans son resume -> le garde-faits le ré-appende
    const llm = { chat: () => Promise.resolve({ message: { content: "Discussion sur le litige." } }) };
    const out = await summarizeConversation({
      llm,
      model: "m",
      previousSummary: null,
      messages: [{ role: "user", content: "Montant reclame : 8 000 EUR, audience 12/03/2026." }],
    });
    expect(out).toContain("Discussion sur le litige.");
    expect(out).toContain("## Faits bruts (preserves)");
    expect(out).toContain("8 000 EUR");
    expect(out).toContain("12/03/2026");
  });
});
