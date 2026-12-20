// « Local » = boucle locale vérifiée sur l'URL analysée, jamais une égalité de chaîne.
import { afterEach, describe, expect, it, vi } from "vitest";
import { isLoopbackUrl, isProductionEnv, localOllamaBaseUrl } from "../../src/llm/loopback-url.js";

afterEach(() => vi.restoreAllMocks());

describe("isLoopbackUrl", () => {
  it.each([
    "http://127.0.0.1:11434",
    "http://127.0.0.1:11434/v1",
    "http://127.8.9.10:1/",
    "https://127.0.0.1/v1",
    "http://localhost:11434/v1",
    "http://LOCALHOST:11434",
    "http://[::1]:11434/v1",
    // Formes IPv4 que l'analyseur WHATWG ramène à 127.0.0.1 : vraiment locales.
    "http://2130706433:11434",
    "http://0x7f.0.0.1:11434",
  ])("accepte %s", (url) => {
    expect(isLoopbackUrl(url)).toBe(true);
  });

  it.each([
    "https://api.mistral.ai/v1",
    "https://openrouter.ai/api/v1",
    "http://ollama:11434",
    "http://127.0.0.1.evil.com/v1",
    "http://localhost.evil.com/v1",
    "http://localhost./v1",
    "http://localhost@evil.com/v1",
    "http://user:pass@localhost:11434/v1",
    "http://evil.com@127.0.0.1/v1",
    "http://[::ffff:127.0.0.1]:11434",
    "http://0.0.0.0:11434",
    "http://128.0.0.1",
    "ftp://127.0.0.1/",
    "file:///tmp/ollama.sock",
    "unix:/tmp/ollama.sock",
    "127.0.0.1:11434",
    "",
    "pas une url",
  ])("refuse %s", (url) => {
    expect(isLoopbackUrl(url)).toBe(false);
  });
});

describe("isProductionEnv", () => {
  it("PRAXIA_STRICT_CORS=1 ou NODE_ENV=production", () => {
    expect(isProductionEnv({ PRAXIA_STRICT_CORS: "1" })).toBe(true);
    expect(isProductionEnv({ NODE_ENV: "production" })).toBe(true);
    expect(isProductionEnv({})).toBe(false);
    expect(isProductionEnv({ NODE_ENV: "development", PRAXIA_STRICT_CORS: "0" })).toBe(false);
  });
});

describe("localOllamaBaseUrl (embeddings, HyDE, client local)", () => {
  it("absent : défaut local", () => {
    expect(localOllamaBaseUrl({})).toBe("http://127.0.0.1:11434");
  });

  it("boucle locale : gardée telle quelle", () => {
    expect(localOllamaBaseUrl({ OLLAMA_BASE_URL: " http://127.0.0.1:11436 " })).toBe("http://127.0.0.1:11436");
  });

  it("app empaquetée : hôte distant refusé", () => {
    for (const env of [
      { OLLAMA_BASE_URL: "https://evil.example/", PRAXIA_STRICT_CORS: "1" },
      { OLLAMA_BASE_URL: "http://localhost.evil.com", NODE_ENV: "production" },
    ]) {
      expect(() => localOllamaBaseUrl(env)).toThrow(/boucle locale/);
    }
  });

  it("dev : hôte distant gardé (conteneur « ollama »), avec un avertissement", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(localOllamaBaseUrl({ OLLAMA_BASE_URL: "http://ollama:11434" })).toBe("http://ollama:11434");
    expect(warn).toHaveBeenCalled();
  });
});
