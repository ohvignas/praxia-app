import { describe, expect, it } from "vitest";

import { createLegalDenseSearch } from "../../src/context/legal-dense-search.js";

describe("createLegalDenseSearch", () => {
  it("retourne undefined sans PRAXIA_SQLITE_VEC_PATH (pas d'extension bundlée)", () => {
    const factory = createLegalDenseSearch({ PRAXIA_DATA_DIR: "/x" });
    expect(factory).toBeUndefined();
  });

  it("retourne une fonction quand PRAXIA_SQLITE_VEC_PATH est présent", () => {
    const factory = createLegalDenseSearch({
      PRAXIA_DATA_DIR: "/x",
      PRAXIA_SQLITE_VEC_PATH: "/some/vec0.dylib",
      OLLAMA_BASE_URL: "http://127.0.0.1:11434",
    });
    expect(typeof factory).toBe("function");
  });

  it("dégrade en [] si l'embed jette (sqlitePath inexistant / Ollama down)", async () => {
    const factory = createLegalDenseSearch({
      PRAXIA_DATA_DIR: "/x",
      PRAXIA_SQLITE_VEC_PATH: "/nonexistent/vec0.dylib",
      OLLAMA_BASE_URL: "http://127.0.0.1:9", // port fermé
    })!;
    const hits = await factory({ sqlitePath: "/nonexistent/search.sqlite", query: "x", k: 5 });
    expect(hits).toEqual([]);
  });
});
