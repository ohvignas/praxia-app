import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { readSelectedChatModel, saveSelectedChatModel } from "../electron/chat-model-settings";

describe("chat-model-settings", () => {
  it("null quand rien n'a été choisi", () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-chat-model-"));
    expect(readSelectedChatModel(dir)).toBeNull();
  });

  it("persiste puis relit le modèle choisi (round-trip)", () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-chat-model-"));
    saveSelectedChatModel(dir, "qwen3.5:4b");
    expect(readSelectedChatModel(dir)).toBe("qwen3.5:4b");
    // Écrase proprement au changement de modèle.
    saveSelectedChatModel(dir, "gemma4:e2b");
    expect(readSelectedChatModel(dir)).toBe("gemma4:e2b");
  });

  it("fichier corrompu → null (jamais de throw au boot)", () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-chat-model-"));
    saveSelectedChatModel(dir, "x");
    const { writeFileSync } = require("node:fs") as typeof import("node:fs");
    writeFileSync(join(dir, "chat-model.json"), "{not json", "utf8");
    expect(readSelectedChatModel(dir)).toBeNull();
  });
});
