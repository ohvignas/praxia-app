import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { searchLegalLibrary } from "../src/index.js";
import { STREAM_FALLBACK_CHUNKS, toJsonl } from "./fixtures/legal-stream-fallback.js";

// Repli streaming : pack avec chunks.jsonl SEUL (pas de search.sqlite, pas de
// legal.sqlite) — cas réel d'un index supprimé faute de disque.

let dir = "";

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

async function writeJsonlOnlyPack(chunks: readonly unknown[] = STREAM_FALLBACK_CHUNKS): Promise<string> {
  dir = await mkdtemp(join(tmpdir(), "praxia-legal-stream-fallback-"));
  await writeFile(join(dir, "chunks.jsonl"), toJsonl(chunks));
  return dir;
}

async function citations(query: string, limit = 5): Promise<string[]> {
  const packDir = dir || (await writeJsonlOnlyPack());
  const hits = await searchLegalLibrary({ packDir, query, limit });
  return hits.map((hit) => hit.citation);
}

describe("repli streaming chunks.jsonl — référence d'article exacte", () => {
  it.each([
    "L. 1235-3 code du travail barème licenciement sans cause réelle sérieuse",
    "L1235-3",
    "article L. 1235-3 du code du travail",
  ])("« %s » → L1235-3 en tête malgré des arrêtés plus riches", async (query) => {
    await writeJsonlOnlyPack();
    const result = await citations(query);
    expect(result[0]).toBe("Code du travail, art. L1235-3");
  });

  it("une correspondance exacte n'est pas dupliquée dans la suite des résultats", async () => {
    await writeJsonlOnlyPack();
    const result = await citations("L1235-3 code du travail", 10);
    expect(result.filter((c) => c === "Code du travail, art. L1235-3")).toHaveLength(1);
  });

  it("respecte les filtres même pour une correspondance exacte", async () => {
    const packDir = await writeJsonlOnlyPack();
    const hits = await searchLegalLibrary({
      packDir,
      query: "L1235-3",
      limit: 5,
      filters: { sourceKinds: ["regulation"] },
    });
    expect(hits.map((h) => h.citation)).not.toContain("Code du travail, art. L1235-3");
  });
});

describe("repli streaming chunks.jsonl — domaine et prior d'autorité", () => {
  it("« heures supplémentaires majoration » → l'article du Code du travail avant l'arrêté leurre", async () => {
    await writeJsonlOnlyPack();
    const result = await citations("heures supplémentaires majoration");
    const article = result.indexOf("Code du travail, art. L3121-36");
    const decoy = result.indexOf("Arrêté du 3 mai 2002 heures supplémentaires majoration");
    expect(article).toBe(0);
    expect(decoy).toBeGreaterThan(article);
  });

  it("« heures supplémentaires impayées » → L3121-36 renvoyé", async () => {
    await writeJsonlOnlyPack();
    const result = await citations("heures supplémentaires impayées");
    expect(result[0]).toBe("Code du travail, art. L3121-36");
  });

  it("« CDD poursuite après terme requalification » → L1243-11 en tête", async () => {
    await writeJsonlOnlyPack();
    const result = await citations("CDD poursuite après terme requalification");
    expect(result[0]).toBe("Code du travail, art. L1243-11");
  });

  it("le domaine (Code du travail) passe devant un article d'un autre code plus riche lexicalement", async () => {
    await writeJsonlOnlyPack();
    // L1235-3 ne recoupe que « indemnité » et « salarié » ; l'article monétaire,
    // lui, porte « barème » et « licenciement » (titre + texte) → plus riche.
    const result = await citations("barème licenciement indemnité salarié", 8);
    const travail = result.indexOf("Code du travail, art. L1235-3");
    const monetaire = result.indexOf("Code monétaire et financier, art. L612-1");
    expect(travail).toBeGreaterThanOrEqual(0);
    expect(monetaire).toBeGreaterThan(travail);
  });

  it("garde un top-K borné : jamais plus de `limit` résultats", async () => {
    await writeJsonlOnlyPack();
    const result = await citations("code du travail licenciement heures cdd", 2);
    expect(result).toHaveLength(2);
  });
});
