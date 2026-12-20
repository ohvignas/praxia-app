import { describe, it, expect } from "vitest";
import { writeFileSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { resolveAgentModelId, readSelectedChatModelFile, resolveChatModelId } from "../../../src/api/v1/praxia/agent/resolve-model";

describe("resolveAgentModelId", () => {
  it("le fichier (sélection live) gagne sur l'env et le défaut", () => {
    expect(
      resolveAgentModelId({ fileModel: "qwen3.5:4b", envModel: "qwen3.5:9b", fallback: "gemma4:e4b" }),
    ).toBe("qwen3.5:4b");
  });
  it("repli sur l'env si pas de fichier", () => {
    expect(
      resolveAgentModelId({ fileModel: null, envModel: "qwen3.5:9b", fallback: "gemma4:e4b" }),
    ).toBe("qwen3.5:9b");
  });
  it("repli sur le défaut si ni fichier ni env", () => {
    expect(
      resolveAgentModelId({ fileModel: null, envModel: undefined, fallback: "gemma4:e4b" }),
    ).toBe("gemma4:e4b");
  });
  it("ignore une chaîne vide", () => {
    expect(
      resolveAgentModelId({ fileModel: "  ", envModel: "qwen3.5:9b", fallback: "gemma4:e4b" }),
    ).toBe("qwen3.5:9b");
  });
});

describe("readSelectedChatModelFile", () => {
  it("lit le modèle depuis un fichier temp valide", () => {
    const filePath = join(tmpdir(), `chat-model-test-${Date.now()}.json`);
    writeFileSync(filePath, JSON.stringify({ chatModel: "qwen3.5:4b" }), "utf8");
    expect(readSelectedChatModelFile(filePath)).toBe("qwen3.5:4b");
  });

  it("renvoie null pour un chemin inexistant", () => {
    expect(readSelectedChatModelFile("/nonexistent/path/chat-model.json")).toBeNull();
  });

  it("renvoie null si chatModel est absent du JSON", () => {
    const filePath = join(tmpdir(), `chat-model-empty-${Date.now()}.json`);
    writeFileSync(filePath, JSON.stringify({ otherKey: "value" }), "utf8");
    expect(readSelectedChatModelFile(filePath)).toBeNull();
  });

  it("renvoie null si path est undefined", () => {
    expect(readSelectedChatModelFile(undefined)).toBeNull();
  });

  it("ne réutilise pas le cache d'un AUTRE fichier au même mtime (anti-collision)", () => {
    // Reproduit le flake CI : deux fichiers DISTINCTS écrits « en même temps »
    // partagent le même mtimeMs sur un FS rapide ; un cache keyé par mtime seul
    // sert alors le modèle de l'un pour l'autre.
    const fileA = join(tmpdir(), `chat-model-collide-A-${Date.now()}-${process.pid}.json`);
    const fileB = join(tmpdir(), `chat-model-collide-B-${Date.now()}-${process.pid}.json`);
    writeFileSync(fileA, JSON.stringify({ chatModel: "qwen3.5:4b" }), "utf8");
    writeFileSync(fileB, JSON.stringify({ otherKey: "x" }), "utf8"); // PAS de chatModel
    // Force EXACTEMENT le même mtime sur les deux fichiers (collision déterministe,
    // mtimeMs identique des deux côtés — pas de résidu nanoseconde).
    const fixed = new Date(1_700_000_000_000);
    utimesSync(fileA, fixed, fixed);
    utimesSync(fileB, fixed, fixed);
    expect(statSync(fileA).mtimeMs).toBe(statSync(fileB).mtimeMs); // collision garantie

    expect(readSelectedChatModelFile(fileA)).toBe("qwen3.5:4b"); // amorce le cache
    expect(readSelectedChatModelFile(fileB)).toBeNull(); // ne doit PAS renvoyer le modèle de fileA
  });
});

describe("resolveChatModelId", () => {
  it("avec seulement OLLAMA_CHAT_MODEL, l'agent obtient ce modèle", () => {
    expect(resolveChatModelId({ OLLAMA_CHAT_MODEL: "gemma4:e2b" })).toBe("gemma4:e2b");
  });
  it("PRAXIA_AGENT_MODEL prime sur OLLAMA_CHAT_MODEL", () => {
    expect(resolveChatModelId({ PRAXIA_AGENT_MODEL: "a", OLLAMA_CHAT_MODEL: "b" })).toBe("a");
  });
  it("repli aligné sur le catalogue (< 24 Go)", () => {
    expect(resolveChatModelId({})).toBe("gemma4:e2b");
  });
});
