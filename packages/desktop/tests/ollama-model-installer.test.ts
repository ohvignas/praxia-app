import { describe, expect, it, vi } from "vitest";

import {
  InsufficientDiskSpaceError,
  OllamaModelInstaller,
} from "../electron/ollama-model-installer";
import { DEFAULT_PRAXIA_MODEL } from "../electron/ollama-model-catalog";

describe("OllamaModelInstaller", () => {
  it("utilise le modèle recommandé pour 16 Go comme défaut Praxia (qwen, RAG)", () => {
    expect(DEFAULT_PRAXIA_MODEL.id).toBe("qwen3.5:9b");
    expect(DEFAULT_PRAXIA_MODEL.name).toBe("Qwen 3.5 9B");
  });

  it("ne télécharge rien quand le modèle par défaut est déjà installé", async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith("/api/tags")) {
        return new Response(JSON.stringify({ models: [{ name: "gemma4:e4b" }] }), { status: 200 });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    const installer = new OllamaModelInstaller({ fetch });

    const result = await installer.ensureInstalled("gemma4:e4b");

    expect(result.status).toBe("installed");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("télécharge le modèle manquant via /api/pull et remonte la progression", async () => {
    const progress: number[] = [];
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith("/api/tags")) {
        return new Response(JSON.stringify({ models: [] }), { status: 200 });
      }
      if (url.endsWith("/api/pull")) {
        const body = [
          JSON.stringify({ status: "pulling manifest" }),
          JSON.stringify({ status: "downloading", completed: 25, total: 100 }),
          JSON.stringify({ status: "downloading", completed: 100, total: 100 }),
          JSON.stringify({ status: "success" }),
        ].join("\n");
        return new Response(body, { status: 200 });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    const installer = new OllamaModelInstaller({ fetch });

    const result = await installer.ensureInstalled("gemma4:e4b", {
      onProgress: (event) => {
        if (typeof event.percent === "number") progress.push(event.percent);
      },
    });

    expect(result.status).toBe("installed");
    expect(progress).toEqual([25, 100]);
    expect(fetch).toHaveBeenLastCalledWith(
      "http://127.0.0.1:11434/api/pull",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ model: "gemma4:e4b", stream: true }),
      }),
    );
  });

  it("supprime le modèle demandé via /api/delete", async () => {
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const installer = new OllamaModelInstaller({ fetch });

    await installer.remove("gemma4:e4b");

    expect(fetch).toHaveBeenCalledWith(
      "http://127.0.0.1:11434/api/delete",
      expect.objectContaining({
        method: "DELETE",
        body: JSON.stringify({ model: "gemma4:e4b" }),
      }),
    );
  });

  it("refuse le téléchargement avant /api/pull quand le dossier modèle manque de place", async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.endsWith("/api/tags")) {
        return new Response(JSON.stringify({ models: [] }), { status: 200 });
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    const installer = new OllamaModelInstaller({
      fetch,
      statfs: () => ({ bavail: 2, bsize: 1024 ** 3 }),
    });

    await expect(
      installer.ensureInstalled("gemma4:e4b", {
        modelsDir: "/Volumes/Cabinet/Praxia/ollama/models",
        requiredFreeBytes: 12 * 1024 ** 3,
      }),
    ).rejects.toBeInstanceOf(InsufficientDiskSpaceError);

    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
