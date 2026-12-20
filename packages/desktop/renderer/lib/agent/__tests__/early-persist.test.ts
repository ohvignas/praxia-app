import { describe, it, expect, vi } from "vitest";
import type { UIMessage } from "ai";
import {
  encodeAiSdkV6,
  isEmptyAssistant,
  persistUserMessageEarly,
  readPersistedError,
  withRunError,
} from "../early-persist";
import { isComposerLocked, shouldIgnoreSend } from "../use-agent-chat-thread-runtime";
import { lastUserWithParent } from "../transport";

const question: UIMessage = { id: "u1", role: "user", parts: [{ type: "text", text: "Quels délais ?" }] };

function deps() {
  return {
    initialize: vi.fn(() => Promise.resolve({ remoteId: "t1" })),
    append: vi.fn(() => Promise.resolve({ ok: true as const })),
  };
}

describe("early-persist", () => {
  it("encodeAiSdkV6 retire l'id, comme aiSDKV6FormatAdapter.encode", () => {
    expect(JSON.parse(encodeAiSdkV6(question))).toEqual({
      role: "user",
      parts: [{ type: "text", text: "Quels délais ?" }],
    });
  });

  it("persistUserMessageEarly initialise le fil puis écrit la question au format ai-sdk/v6", async () => {
    const d = deps();
    await persistUserMessageEarly(d, question, null);
    expect(d.initialize).toHaveBeenCalledTimes(1);
    expect(d.append).toHaveBeenCalledWith("t1", {
      id: "u1",
      parent_id: null,
      format: "ai-sdk/v6",
      content: encodeAiSdkV6(question),
    });
  });

  it("withRunError crée un message assistant d'erreur quand le tour n'a rien produit", () => {
    const err = { code: "model_missing" as const, message: "m" };
    expect(withRunError([question], err, () => "e1")).toEqual([
      question,
      { id: "e1", role: "assistant", parts: [], metadata: { custom: { error: err } } },
    ]);
  });

  it("withRunError garde la réponse partielle et y accroche l'erreur", () => {
    const err = { code: "timeout" as const, message: "x" };
    const partial: UIMessage = {
      id: "a1",
      role: "assistant",
      parts: [{ type: "text", text: "Bonjour" }],
      metadata: { custom: { reasoningMs: 3 } },
    };
    const [, updated] = withRunError([question, partial], err, () => "unused");
    expect(updated).toEqual({ ...partial, metadata: { custom: { reasoningMs: 3, error: err } } });
  });

  it("isEmptyAssistant : assistant sans contenu ni erreur seulement", () => {
    expect(isEmptyAssistant({ id: "a", role: "assistant", parts: [] })).toBe(true);
    expect(
      isEmptyAssistant({ id: "a", role: "assistant", parts: [], metadata: { custom: { error: { code: "timeout" } } } }),
    ).toBe(false);
    expect(isEmptyAssistant({ id: "a", role: "assistant", parts: [{ type: "text", text: "x" }] })).toBe(false);
    expect(isEmptyAssistant(question)).toBe(false);
  });

  it("readPersistedError relit l'erreur enregistrée, et rien sur un message normal", () => {
    expect(readPersistedError({ custom: { error: { code: "timeout", message: "x" } } })).toBe(
      JSON.stringify({ code: "timeout", message: "x" }),
    );
    expect(readPersistedError({ custom: { reasoningMs: 3 } })).toBeNull();
    expect(readPersistedError(undefined)).toBeNull();
  });

  it("lastUserWithParent : dernière question et message précédent", () => {
    const a: UIMessage = { id: "a1", role: "assistant", parts: [{ type: "text", text: "x" }] };
    const empty: UIMessage = { id: "a0", role: "assistant", parts: [] };
    const q2: UIMessage = { id: "u2", role: "user", parts: [] };
    expect(lastUserWithParent([question])).toEqual({ lastUser: question, parentId: null });
    expect(lastUserWithParent([question, a, q2])).toEqual({ lastUser: q2, parentId: "a1" });
    expect(lastUserWithParent([question, q2])).toEqual({ lastUser: q2, parentId: "u1" });
    // L'assistant vide n'est pas écrit : la question suivante se rattache à la précédente.
    expect(lastUserWithParent([question, empty, q2])).toEqual({ lastUser: q2, parentId: "u1" });
    expect(lastUserWithParent([])).toBeNull();
  });
});

describe("isComposerLocked", () => {
  it("composer verrouillé pendant une reprise", () => {
    expect(isComposerLocked({ isRunning: false, resumePending: true, modelBusy: false, historyLoading: false })).toBe(true);
  });
  it("verrouillé tant que l'historique du fil charge (sinon la question devient une nouvelle racine)", () => {
    expect(isComposerLocked({ isRunning: false, resumePending: false, modelBusy: false, historyLoading: true })).toBe(true);
  });
  it("verrouillé pendant une réponse ou si le modèle n'est pas prêt, libre sinon", () => {
    expect(isComposerLocked({ isRunning: true, resumePending: false, modelBusy: false, historyLoading: false })).toBe(true);
    expect(isComposerLocked({ isRunning: false, resumePending: false, modelBusy: true, historyLoading: false })).toBe(true);
    expect(isComposerLocked({ isRunning: false, resumePending: false, modelBusy: false, historyLoading: false })).toBe(false);
  });
});

describe("shouldIgnoreSend", () => {
  it("ignore l'envoi pendant un autre envoi, une reprise ou le chargement de l'historique", () => {
    expect(shouldIgnoreSend({ busy: true, resumePending: false, historyLoading: false })).toBe(true);
    expect(shouldIgnoreSend({ busy: false, resumePending: true, historyLoading: false })).toBe(true);
    expect(shouldIgnoreSend({ busy: false, resumePending: false, historyLoading: true })).toBe(true);
    expect(shouldIgnoreSend({ busy: false, resumePending: false, historyLoading: false })).toBe(false);
  });
});
