import { describe, it, expect } from "vitest";
import { countToComplete, toCompleteMark } from "../to-complete";

describe("countToComplete", () => {
  it("compte « [à compléter] » et « [à compléter : …] », quelle que soit la casse", () => {
    expect(countToComplete("A [à compléter] B [à compléter : adresse du client] C [À compléter:date]")).toBe(3);
  });

  it("ignore un crochet qui ne suit pas la forme du repère", () => {
    expect(countToComplete("[à compléterXYZ] [à compléter")).toBe(0);
  });

  it("un repère ne s'étend pas sur deux lignes", () => {
    expect(countToComplete("[à compléter : adresse\ndu client]")).toBe(0);
  });
});

describe("variantes d'écriture du repère (revue #629)", () => {
  it("« [A compléter] » sans accent sur le A, et « a completer » sans aucun accent, sont comptés", () => {
    expect(countToComplete("[A compléter] puis [a completer : adresse du client]")).toBe(2);
  });

  it("accent décomposé (a + accent grave combinant) compté comme « à »", () => {
    expect(countToComplete("[à compléter : date du jour]")).toBe(1);
  });
});

describe("libellés des repères : identiques côté écran et côté serveur", () => {
  it("chaque champ du serveur donne le même repère que celui que l'écran cherche", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(__dirname, "../../../../server/src/api/v1/praxia/templates/fill.ts"), "utf8");
    const start = src.indexOf("TEMPLATE_FIELD_MARK_LABELS");
    const block = src.slice(start, src.indexOf("};", start));
    const entries = [...block.matchAll(/^\s*"?([\w.]+)"?:\s*"([^"]+)",?$/gm)].map((m) => [m[1]!, m[2]!] as const);
    expect(entries.length).toBeGreaterThanOrEqual(13);
    for (const [field, label] of entries) expect(toCompleteMark(field)).toBe(`[à compléter : ${label}]`);
  });
});
