import { describe, it, expect } from "vitest";
import { coreMessageToText } from "../../../src/api/v1/praxia/agent/compaction/message-text.js";

// Formes reelles de l'AI SDK v5 (@ai-sdk/provider-utils 4.x)
// ToolCallPart  : { type: 'tool-call',   toolName, input }
// ToolResultPart: { type: 'tool-result', toolName, output: { type: 'text'|'json', value } }

describe("coreMessageToText", () => {
  it("renvoie le contenu string directement", () => {
    expect(coreMessageToText({ role: "user", content: "Bonjour" })).toBe("Bonjour");
  });

  it("renvoie vide pour un message sans contenu", () => {
    expect(coreMessageToText({})).toBe("");
    expect(coreMessageToText({ content: undefined })).toBe("");
  });

  it("extrait le texte d'une part textuelle", () => {
    const m = {
      role: "assistant",
      content: [{ type: "text", text: "Voici ma reponse" }],
    };
    expect(coreMessageToText(m)).toBe("Voici ma reponse");
  });

  it("concatene plusieurs parts textuelles", () => {
    const m = {
      role: "assistant",
      content: [
        { type: "text", text: "Partie 1" },
        { type: "text", text: "Partie 2" },
      ],
    };
    expect(coreMessageToText(m)).toBe("Partie 1 Partie 2");
  });

  it("convertit une ToolCallPart en digest [appel outil X]", () => {
    const m = {
      role: "assistant",
      content: [
        {
          type: "tool-call",
          toolCallId: "call-123",
          toolName: "rechercher_dossier",
          input: { query: "contrat Dupont" },
        },
      ],
    };
    const result = coreMessageToText(m);
    expect(result).toBe("[appel outil rechercher_dossier]");
  });

  it("convertit une ToolResultPart text en digest [outil X -> ...]", () => {
    const m = {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "call-123",
          toolName: "rechercher_dossier",
          // Format AI SDK v5 : output = { type: 'text', value: string }
          output: { type: "text", value: "Contrat signe le 12/03/2026 pour 4500 EUR" },
        },
      ],
    };
    const result = coreMessageToText(m);
    expect(result).toContain("[outil rechercher_dossier ->");
    expect(result).toContain("4500 EUR");
  });

  it("convertit une ToolResultPart json en digest [outil X -> ...]", () => {
    const m = {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "call-456",
          toolName: "chercher_bibliotheque_juridique",
          // Format AI SDK v5 : output = { type: 'json', value: object }
          output: { type: "json", value: { article: "L1234-1", titre: "Obligations" } },
        },
      ],
    };
    const result = coreMessageToText(m);
    expect(result).toContain("[outil chercher_bibliotheque_juridique ->");
    expect(result).toContain("L1234-1");
  });

  it("tronque les resultats longs avec ...", () => {
    const longText = "x".repeat(300);
    const m = {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "call-789",
          toolName: "mon_outil",
          output: { type: "text", value: longText },
        },
      ],
    };
    const result = coreMessageToText(m);
    expect(result).toContain("...");
    // Le digest est borne a 200 + le prefixe "[outil mon_outil -> " + "]"
    expect(result.length).toBeLessThan(250);
  });

  it("fallback defensif : output direct (pas emballe dans { type, value })", () => {
    const m = {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "call-abc",
          toolName: "outil_legacy",
          output: "resultat direct",
        },
      ],
    };
    const result = coreMessageToText(m);
    expect(result).toBe("[outil outil_legacy -> resultat direct]");
  });

  it("fallback defensif : champ result au lieu de output", () => {
    const m = {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "call-def",
          toolName: "outil_result",
          result: "valeur via result",
        },
      ],
    };
    const result = coreMessageToText(m);
    expect(result).toBe("[outil outil_result -> valeur via result]");
  });

  it("ignore les parts inconnues (type non reconnu)", () => {
    const m = {
      role: "assistant",
      content: [
        { type: "text", text: "Texte normal" },
        { type: "image", url: "http://example.com/img.png" },
        { type: "text", text: "Suite" },
      ],
    };
    expect(coreMessageToText(m)).toBe("Texte normal Suite");
  });

  it("renvoie vide pour un tableau de parts vide", () => {
    expect(coreMessageToText({ role: "user", content: [] })).toBe("");
  });

  it("mele text et tool-result dans un meme message", () => {
    const m = {
      role: "assistant",
      content: [
        { type: "text", text: "J'ai cherche et trouve :" },
        {
          type: "tool-result",
          toolCallId: "call-xyz",
          toolName: "recherche_approfondie",
          output: { type: "text", value: "Article 700 CPC applicable" },
        },
      ],
    };
    const result = coreMessageToText(m);
    expect(result).toContain("J'ai cherche et trouve :");
    expect(result).toContain("[outil recherche_approfondie ->");
    expect(result).toContain("Article 700 CPC");
  });
});
