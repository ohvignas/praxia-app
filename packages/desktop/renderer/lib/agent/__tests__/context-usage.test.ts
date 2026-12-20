import { describe, it, expect } from "vitest";
import { readCompacted, readContextNotice, effectiveContextLength } from "../context-usage";

describe("readCompacted", () => {
  it("true quand metadata.custom.compacted === true", () => {
    expect(readCompacted({ custom: { compacted: true } })).toBe(true);
  });
  it("false sinon", () => {
    expect(readCompacted({ custom: {} })).toBe(false);
    expect(readCompacted(null)).toBe(false);
    expect(readCompacted({})).toBe(false);
  });
});

describe("effectiveContextLength", () => {
  it("en ligne : la fenêtre exposée par le serveur, quel que soit le num_ctx local", () => {
    expect(effectiveContextLength("online", { online: 131_072, local: 16384 })).toBe(131_072);
  });
  it("en ligne sans valeur serveur : aucun total (jamais le num_ctx local)", () => {
    expect(effectiveContextLength("online", { online: undefined, local: 16384 })).toBeUndefined();
  });
  it("local et premium : le num_ctx local", () => {
    expect(effectiveContextLength("local", { online: 65_536, local: 16384 })).toBe(16384);
    expect(effectiveContextLength("premium", { online: 65_536, local: 16384 })).toBe(16384);
  });
  it("inconnu : aucun total local trompeur", () => {
    expect(effectiveContextLength("unknown", { online: 65_536, local: 16384 })).toBeUndefined();
  });
});

describe("readContextNotice : messages anciens ni envoyés ni résumés", () => {
  const read = (omitted: unknown, reason?: string) => readContextNotice({ custom: { contextNotice: { omitted, reason } } });
  it("résumé en attente, en échec, impossible", () => {
    expect(read(53, "pending")).toBe(
      "Cette réponse ne tient pas compte des 53 messages les plus anciens : leur résumé n'est pas encore prêt. Reposez votre question dans quelques minutes s'ils sont importants.",
    );
    expect(read(53, "failed")).toContain("leur résumé a échoué. Praxia réessaie après cette réponse.");
    expect(read(1, "failed")).toContain("du message le plus ancien : son résumé a échoué");
    expect(read(2, "unavailable")).toContain("la conversation est trop longue pour le contexte du modèle.");
  });
  it("rien à dire sinon", () => {
    expect(read(0, "pending")).toBeNull();
    expect(read("3", "pending")).toBeNull();
    expect(readContextNotice({ custom: { compacted: true } })).toBeNull();
    expect(readContextNotice(undefined)).toBeNull();
    expect(readContextNotice(null)).toBeNull();
  });
});
