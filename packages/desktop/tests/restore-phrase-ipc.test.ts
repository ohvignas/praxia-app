import { describe, expect, it, vi } from "vitest";

import { registerRestorePhraseIpc, type RestorePhraseIpcDeps } from "../electron/restore-phrase-ipc";

const PHRASE = Array.from({ length: 24 }, () => "abandon").join(" ");

function harness(over: Partial<RestorePhraseIpcDeps> = {}) {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const deps: RestorePhraseIpcDeps = {
    needed: vi.fn(async () => true),
    isValid: vi.fn((m: string) => m === PHRASE),
    restore: vi.fn(async () => "opened" as const),
    ...over,
  };
  registerRestorePhraseIpc({ handle: (channel, fn) => void handlers.set(channel, fn as never) }, deps);
  const call = (input: unknown) => handlers.get("praxia:restore-from-phrase")!({}, input);
  return { deps, call };
}

describe("praxia:restore-from-phrase", () => {
  it("phrase valide : restaure et ouvre la base", async () => {
    const h = harness();
    expect(await h.call(PHRASE)).toEqual({ restored: true, servicesStarted: true });
    expect(h.deps.restore).toHaveBeenCalledWith(PHRASE);
  });

  it("espaces, retours à la ligne et majuscules sont normalisés", async () => {
    const h = harness();
    await h.call(`  ${PHRASE.toUpperCase().replace(/ /g, " \n ")}  `);
    expect(h.deps.restore).toHaveBeenCalledWith(PHRASE);
  });

  it("charte pas encore finalisée : clé restaurée, l'accueil démarrera les services", async () => {
    const h = harness({ restore: vi.fn(async () => "restored" as const) });
    expect(await h.call(PHRASE)).toEqual({ restored: true, servicesStarted: false });
  });

  it("la base ne s'ouvre pas avec cette phrase : refus, la saisie reste possible", async () => {
    const h = harness({ restore: vi.fn(async () => "not_opened" as const) });
    expect(await h.call(PHRASE)).toEqual({ restored: false, reason: "not_opened" });
  });

  it("services en échec (Touch ID annulé, moteur arrêté) : motif services_failed, la clé non prouvée est gardée", async () => {
    const h = harness({ restore: vi.fn(async () => "services_failed" as const) });
    expect(await h.call(PHRASE)).toEqual({ restored: false, reason: "services_failed" });
  });

  it("sel introuvable : motif salt_missing", async () => {
    const h = harness({ restore: vi.fn(async () => "salt_missing" as const) });
    expect(await h.call(PHRASE)).toEqual({ restored: false, reason: "salt_missing" });
  });

  it("phrase invalide : rien n'est écrit", async () => {
    const h = harness();
    expect(await h.call("trois mots seulement")).toEqual({ restored: false, reason: "invalid_phrase" });
    expect(await h.call(42)).toEqual({ restored: false, reason: "invalid_phrase" });
    expect(h.deps.restore).not.toHaveBeenCalled();
  });

  it("aucune restauration attendue (clé présente, ou pas de base) : refus, la clé en place n'est jamais remplacée", async () => {
    const h = harness({ needed: vi.fn(async () => false) });
    expect(await h.call(PHRASE)).toEqual({ restored: false, reason: "not_needed" });
    expect(h.deps.restore).not.toHaveBeenCalled();
  });
});
