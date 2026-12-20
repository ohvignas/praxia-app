// Test de regression qualite : verifie que le filet garde-faits preserve
// les donnees critiques meme quand un modele local les omet dans son resume.
import { describe, it, expect } from "vitest";
import { summarizeConversation } from "../../../src/api/v1/praxia/agent/compaction/conversation-summarizer.js";

// Conversation juridique realiste contenant des faits saillants identifies
const FIXTURE_MESSAGES = [
  {
    role: "user",
    content:
      "Bonjour, je souhaite faire le point sur le dossier Durand c. SARL Immo-Centre. " +
      "La premiere audience est fixee au 12 mars 2026 devant le TGI de Lyon. " +
      "Notre client reclame 4 500 EUR de dommages-interets pour vice cache.",
  },
  {
    role: "assistant",
    content:
      "Bien. Le dossier est enregistre sous la reference RG 24/0190. " +
      "J'ai note l'audience du 12 mars 2026 et le montant de 4 500 EUR. " +
      "Avez-vous recu les conclusions adverses ?",
  },
  {
    role: "user",
    content:
      "Oui, recues hier. L'adverse conteste le montant et propose un reglement amiable a 2 000 EUR. " +
      "Nous maintenons notre position : 4 500 EUR ou jugement.",
  },
];

// Modele qui produit un resume volontairement incomplet (oublie le montant et la reference)
function lossyLlm() {
  return {
    chat: (_input: { model: string; messages: ReadonlyArray<{ role: string; content: string }> }) =>
      Promise.resolve({
        message: {
          content:
            "## Faits cles\nDiscussion sur un litige immobilier avec la SARL Immo-Centre.\n" +
            "## Decisions / consignes\nMaintenir la position au jugement.\n" +
            "## Entites & dossiers\nTGI de Lyon, audience mars 2026.\n" +
            "## Questions ouvertes\nReponse aux conclusions adverses a preparer.",
        },
      }),
  };
}

describe("summary-eval : filet garde-faits (offline, modele mock lossy)", () => {
  it("re-injecte 4 500 EUR et RG 24/0190 absents du resume produit par le modele", async () => {
    const summary = await summarizeConversation({
      llm: lossyLlm(),
      model: "mock",
      previousSummary: null,
      messages: FIXTURE_MESSAGES,
    });

    // Le modele lossy a produit un resume sans le montant ni la reference
    // -> le garde-faits doit les avoir re-injectes dans la section Faits bruts
    expect(summary).toContain("4 500 EUR");
    expect(summary).toContain("RG 24/0190");

    // La section Faits bruts signale bien une re-injection
    expect(summary).toContain("Faits bruts");
  });

  it("les faits re-injectes sont bien presents en annexe verbatim", async () => {
    // Verifie aussi que le premier message source contient les faits attendus
    const summary = await summarizeConversation({
      llm: lossyLlm(),
      model: "mock",
      previousSummary: null,
      messages: FIXTURE_MESSAGES,
    });

    // La section Faits bruts liste les valeurs manquantes sous forme de puces
    expect(summary).toMatch(/- 4 500 EUR/);
    expect(summary).toMatch(/- RG 24\/0190/);
  });
});
