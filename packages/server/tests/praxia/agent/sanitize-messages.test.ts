import { convertToModelMessages, type ModelMessage, type UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { toModelMessages } from "../../../src/api/v1/praxia/agent/sanitize-messages";

/**
 * Durcissement contre les appels d'outil laissés INCOMPLETS par un abort : ouvrir une
 * nouvelle conversation pendant qu'un outil tourne, bouton Stop, ou reload mid-réponse
 * laisse un message assistant avec un `tool-call` jamais résolu (state `input-available`
 * sans `output`, ou `input-streaming`). Renvoyé tel quel au LLM, cet appel orphelin est
 * un `tool_use` sans `tool_result` -> le provider le rejette (et c'est le terrain du
 * crash rouge « messages do not match the ModelMessage[] schema » observé en concurrence
 * de chats). `toModelMessages` abandonne ces appels incomplets et retire les messages
 * devenus vides, sans toucher aux tours d'outil terminés ni au texte.
 */

function toolCall(state: string, withOutput: boolean): UIMessage["parts"][number] {
  return {
    type: "tool-chercher_bibliotheque_juridique",
    toolCallId: "call_1",
    state,
    input: { requete: "licenciement faute grave" },
    ...(withOutput ? { output: { articles: ["L1234-1"] } } : {}),
  } as UIMessage["parts"][number];
}

function hasToolCall(messages: ModelMessage[]): boolean {
  return messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === "tool-call"));
}

describe("toModelMessages", () => {
  it("abandonne un appel d'outil INCOMPLET (aborté) et retire le message assistant vide", async () => {
    const messages: Omit<UIMessage, "id">[] = [
      { role: "user", parts: [{ type: "text", text: "Cherche la jurisprudence." }] },
      { role: "assistant", parts: [toolCall("input-available", false)] },
    ];

    // Référence : la conversion BRUTE laisse passer l'appel orphelin (assistant tool-call
    // sans tool-result) -> ce qui casse côté provider.
    const raw = await convertToModelMessages(messages);
    expect(hasToolCall(raw)).toBe(true);

    // Durci : l'appel orphelin est abandonné, le message assistant devenu vide est retiré.
    const safe = await toModelMessages(messages);
    expect(hasToolCall(safe)).toBe(false);
    expect(safe.some((m) => m.role === "user")).toBe(true);
    for (const m of safe) {
      if (typeof m.content === "string") expect(m.content.trim()).not.toBe("");
      else if (Array.isArray(m.content)) expect(m.content.length).toBeGreaterThan(0);
    }
  });

  it("abandonne aussi un appel resté en `input-streaming` (jamais finalisé)", async () => {
    const messages: Omit<UIMessage, "id">[] = [
      { role: "user", parts: [{ type: "text", text: "Cherche." }] },
      { role: "assistant", parts: [toolCall("input-streaming", false)] },
    ];
    const safe = await toModelMessages(messages);
    expect(hasToolCall(safe)).toBe(false);
    expect(safe.map((m) => m.role)).toEqual(["user"]);
  });

  it("PRÉSERVE un tour d'outil NORMAL (output-available) — pas de drop abusif", async () => {
    const messages: Omit<UIMessage, "id">[] = [
      { role: "user", parts: [{ type: "text", text: "Cherche un article." }] },
      { role: "assistant", parts: [toolCall("output-available", true)] },
    ];
    const safe = await toModelMessages(messages);
    // L'appel complet survit : tool-call (assistant) + tool-result (rôle tool).
    expect(hasToolCall(safe)).toBe(true);
    expect(safe.some((m) => m.role === "tool")).toBe(true);
  });

  it("laisse passer un échange texte normal inchangé", async () => {
    const messages: Omit<UIMessage, "id">[] = [
      { role: "user", parts: [{ type: "text", text: "Bonjour" }] },
      { role: "assistant", parts: [{ type: "text", text: "Bonjour, comment aider ?" }] },
    ];
    const safe = await toModelMessages(messages);
    expect(safe.map((m) => m.role)).toEqual(["user", "assistant"]);
  });
  it("ignore un message assistant d'erreur sans parts", async () => {
    const user = (text: string): Omit<UIMessage, "id"> => ({ role: "user", parts: [{ type: "text", text }] });
    const errorRow = {
      id: "q:error",
      role: "assistant",
      parts: [],
      metadata: { custom: { error: { code: "unknown", message: "x" } } },
    } as UIMessage;
    const out = await toModelMessages([user("q"), errorRow, user("q2")]);
    expect(out.map((m) => m.role)).toEqual(["user", "user"]);
  });
});
