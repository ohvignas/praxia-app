// praxia:onboarding-state : le processus principal dit si le dossier de données configuré contient déjà une base.
import { describe, expect, it } from "vitest";
import { CHARTER_TEXT_SHA256, CHARTER_VERSION } from "../electron/charter-current";
import { buildOnboardingState, isCharterFinalized, isDatabaseInitialized } from "../electron/onboarding-state";

function statOf(files: Record<string, { size: number; dir?: boolean }>) {
  return (p: string) => {
    const f = files[p];
    if (!f) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return { size: f.size, isFile: () => !f.dir };
  };
}

describe("isDatabaseInitialized", () => {
  it("stockage pas configuré : pas de base", () => {
    expect(isDatabaseInitialized(null, statOf({}))).toBe(false);
  });

  it("dossier configuré sans praxia.db : pas de base", () => {
    expect(isDatabaseInitialized("/Users/x/Praxia", statOf({}))).toBe(false);
  });

  it("praxia.db vide (création interrompue) : pas de base", () => {
    expect(isDatabaseInitialized("/Users/x/Praxia", statOf({ "/Users/x/Praxia/praxia.db": { size: 0 } }))).toBe(false);
  });

  it("praxia.db non vide : base initialisée", () => {
    expect(isDatabaseInitialized("/Users/x/Praxia", statOf({ "/Users/x/Praxia/praxia.db": { size: 4096 } }))).toBe(true);
  });

  it("praxia.db est un dossier : pas de base", () => {
    expect(isDatabaseInitialized("/Users/x/Praxia", statOf({ "/Users/x/Praxia/praxia.db": { size: 64, dir: true } }))).toBe(
      false,
    );
  });
});

const accepted = { name: "Me Dupont", acceptedAt: "2026-11-26T09:00:00.000Z", version: CHARTER_VERSION, textSha256: CHARTER_TEXT_SHA256 };
const finalized = { ...accepted, finalizedAt: "2026-11-26T09:05:00.000Z" };

describe("isCharterFinalized", () => {
  it("fichier absent : non", () => {
    expect(isCharterFinalized(null)).toBe(false);
  });

  it("acceptation enregistrée mais accueil pas terminé (sans finalizedAt) : non", () => {
    expect(isCharterFinalized(JSON.stringify(accepted))).toBe(false);
  });

  it("acceptation finalisée de la charte en vigueur : oui", () => {
    expect(isCharterFinalized(JSON.stringify(finalized))).toBe(true);
  });

  it("acceptation finalisée d'une autre version de la charte : non, l'accord est redemandé", () => {
    expect(isCharterFinalized(JSON.stringify({ ...finalized, version: "0.9" }))).toBe(false);
  });

  it("acceptation finalisée d'un autre texte (même version) : non", () => {
    expect(isCharterFinalized(JSON.stringify({ ...finalized, textSha256: "b".repeat(64) }))).toBe(false);
  });

  it("charte en vigueur passée en paramètre : c'est elle qui fait foi", () => {
    const next = { version: "2.0", textSha256: "c".repeat(64) };
    expect(isCharterFinalized(JSON.stringify(finalized), next)).toBe(false);
    expect(isCharterFinalized(JSON.stringify({ ...finalized, ...next }), next)).toBe(true);
  });

  it.each([
    ["pas du JSON", "{pas du json"],
    ["vide", ""],
    ["null", "null"],
    ["tableau", "[]"],
    ["finalizedAt seul, sans acceptation", JSON.stringify({ finalizedAt: "2026-11-26T09:05:00.000Z" })],
    ["finalizedAt qui n'est pas une date", JSON.stringify({ ...accepted, finalizedAt: "bientôt" })],
    ["finalizedAt booléen", JSON.stringify({ ...accepted, finalizedAt: true })],
    ["finalizedAt vide", JSON.stringify({ ...accepted, finalizedAt: "" })],
    ["sans nom", JSON.stringify({ ...finalized, name: "" })],
    ["empreinte invalide", JSON.stringify({ ...finalized, textSha256: "abc" })],
    ["acceptedAt invalide", JSON.stringify({ ...finalized, acceptedAt: "hier" })],
  ])("fichier corrompu ou incomplet (%s) : non", (_nom, raw) => {
    expect(isCharterFinalized(raw)).toBe(false);
  });
});

describe("buildOnboardingState", () => {
  const stat = statOf({ "/d/praxia.db": { size: 10 } });

  it("base présente + charte absente : accueil pas terminé", () => {
    expect(buildOnboardingState({ dataRoot: "/d", trialMode: false, stat, charter: null })).toEqual({
      initialized: false,
      baseExists: true,
      charterFinalized: false,
      restoreRequired: false,
      trialMode: false,
    });
  });

  it("base présente + charte acceptée non finalisée : accueil pas terminé", () => {
    expect(buildOnboardingState({ dataRoot: "/d", trialMode: false, stat, charter: JSON.stringify(accepted) })).toMatchObject({
      initialized: false,
      baseExists: true,
      charterFinalized: false,
    });
  });

  it("base présente + charte finalisée : accueil terminé", () => {
    expect(buildOnboardingState({ dataRoot: "/d", trialMode: true, stat, charter: JSON.stringify(finalized) })).toEqual({
      initialized: true,
      baseExists: true,
      charterFinalized: true,
      restoreRequired: false,
      trialMode: true,
    });
  });

  it("charte finalisée sans base (poste client, ou dossier vidé) : pas « initialisée », la charte reste dite", () => {
    expect(buildOnboardingState({ dataRoot: null, trialMode: false, stat, charter: JSON.stringify(finalized) })).toEqual({
      initialized: false,
      baseExists: false,
      charterFinalized: true,
      restoreRequired: false,
      trialMode: false,
    });
  });

  it("base présente sans clé sur ce Mac : restauration par la phrase requise, accueil pas terminé", () => {
    expect(
      buildOnboardingState({ dataRoot: "/d", trialMode: false, stat, charter: JSON.stringify(finalized), keyExists: false }),
    ).toMatchObject({ initialized: false, baseExists: true, restoreRequired: true });
  });

  it("clé restaurée pas encore prouvée sur la base : l'écran de restauration reste proposé", () => {
    expect(
      buildOnboardingState({ dataRoot: "/d", trialMode: false, stat, charter: JSON.stringify(finalized), keyExists: true, restoreUnverified: true }),
    ).toMatchObject({ initialized: false, restoreRequired: true });
  });

  it("pas de base, pas de clé : installation neuve, pas de restauration", () => {
    expect(buildOnboardingState({ dataRoot: null, trialMode: false, stat, charter: null, keyExists: false })).toMatchObject({
      restoreRequired: false,
    });
  });
});
