// praxia:choose-storage : le renderer dit seulement quel modèle a été choisi ; le main calcule l'espace lui-même.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import {
  chatModelChoiceFromRequest,
  parseStorageChoiceRequest,
  trialModeRefusal,
} from "../electron/storage-choice";

const GIB = 1024 ** 3;
const sizes: Record<string, number> = { "qwen3.5:9b": 6.6 * GIB };
const sizeOf = (id: string) => sizes[id] ?? null;

describe("parseStorageChoiceRequest", () => {
  it("accepte le modèle en ligne ou un identifiant de modèle local", () => {
    expect(parseStorageChoiceRequest({ chatModel: "online" })).toEqual({ chatModel: "online" });
    expect(parseStorageChoiceRequest({ chatModel: "skipped" })).toEqual({ chatModel: "skipped" });
    expect(parseStorageChoiceRequest({ chatModel: { modelId: "qwen3.5:9b" } })).toEqual({ chatModel: { modelId: "qwen3.5:9b" } });
  });

  it("toute autre forme est ignorée (appel des Réglages sans argument, ou entrée invalide)", () => {
    for (const raw of [undefined, null, "online", {}, { chatModel: "cloud" }, { chatModel: { modelId: 3 } }, { chatModel: { modelId: "x".repeat(200) } }]) {
      expect(parseStorageChoiceRequest(raw)).toBeNull();
    }
  });
});

describe("chatModelChoiceFromRequest", () => {
  it("en ligne : rien à télécharger", () => {
    expect(chatModelChoiceFromRequest({ chatModel: "online" }, sizeOf, 3 * GIB)).toEqual({ kind: "online" });
    expect(chatModelChoiceFromRequest({ chatModel: "skipped" }, sizeOf, 3 * GIB)).toEqual({ kind: "skipped" });
  });

  it("modèle local connu : sa taille vient de la liste du main, jamais du renderer", () => {
    expect(chatModelChoiceFromRequest({ chatModel: { modelId: "qwen3.5:9b" } }, sizeOf, 3 * GIB)).toEqual({
      kind: "local",
      sizeBytes: 6.6 * GIB,
    });
  });

  it("modèle inconnu ou requête absente : modèle effectif du main", () => {
    expect(chatModelChoiceFromRequest({ chatModel: { modelId: "inconnu" } }, sizeOf, 3 * GIB)).toEqual({
      kind: "local",
      sizeBytes: 3 * GIB,
    });
    expect(chatModelChoiceFromRequest(null, sizeOf, 3 * GIB)).toEqual({ kind: "local", sizeBytes: 3 * GIB });
  });
});

describe("trialModeRefusal", () => {
  it("hors essai : aucun refus", () => {
    expect(trialModeRefusal({ trialMode: false, alreadyConfigured: true, profileRefusal: null })).toBeNull();
  });

  it("essai, emplacement déjà choisi : on ne le change pas", () => {
    expect(trialModeRefusal({ trialMode: true, alreadyConfigured: true, profileRefusal: null })).toMatchObject({
      code: "trial-profile",
    });
  });

  it("essai, premier choix hors de la copie : code « trial-profile », la raison technique reste pour le journal", () => {
    expect(trialModeRefusal({ trialMode: true, alreadyConfigured: false, profileRefusal: "hors copie" })).toEqual({
      code: "trial-profile",
      reason: "hors copie",
    });
  });

  it("essai, premier choix dans la copie : permis", () => {
    expect(trialModeRefusal({ trialMode: true, alreadyConfigured: false, profileRefusal: null })).toBeNull();
  });
});

// Spec #643 §3.3 : le principal ne renvoie qu'un code ; la raison technique part au journal.
describe("main.ts — chooseStorageConfig ne renvoie que des codes", () => {
  const main = readFileSync(path.join(__dirname, "..", "electron", "main.ts"), "utf8");
  const start = main.indexOf("async function chooseStorageConfig(");
  const body = main.slice(start, main.indexOf("\n}\n", start));

  it("aucune phrase renvoyée au renderer", () => {
    expect(start).toBeGreaterThan(0);
    expect(body).not.toMatch(/\berror:/);
  });

  it("mode sonde : code probe-mode", () => {
    expect(body).toContain('if (probeDir !== null) return refuse("probe-mode"');
  });

  it("la raison technique du refus est journalisée", () => {
    expect(body).toContain("[storage] dossier refusé");
  });
});
