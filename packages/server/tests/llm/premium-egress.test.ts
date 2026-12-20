import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { premiumChatConsented } from "../../src/llm/premium-egress.js";
import { RoutingLlmClient } from "../../src/llm/routing-llm-client.js";
import type { ServerLlmClient } from "../../src/api/v1/openai/handler-context.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "premium-egress-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const settings = (consent: unknown): string => {
  const file = join(dir, "premium-llm-settings.json");
  writeFileSync(file, JSON.stringify({ version: 1, cloudLlmConsent: consent }));
  return file;
};

describe("premiumChatConsented (fichier de consentement posé par le desktop)", () => {
  it("proxy Premium actif + consentement ⇒ true (relu à chaque appel)", () => {
    const file = settings(true);
    const env = { PRAXIA_PREMIUM_LLM_SETTINGS_FILE: file };
    expect(premiumChatConsented(env)).toBe(true);
    writeFileSync(file, JSON.stringify({ version: 1, cloudLlmConsent: false }));
    expect(premiumChatConsented(env)).toBe(false);
  });

  it("variable absente ou vide (pas de proxy Premium) ⇒ false", () => {
    expect(premiumChatConsented({})).toBe(false);
    expect(premiumChatConsented({ PRAXIA_PREMIUM_LLM_SETTINGS_FILE: "" })).toBe(false);
  });

  it("fichier absent, illisible ou d'une autre version ⇒ false (le proxy relaie alors en local)", () => {
    expect(premiumChatConsented({ PRAXIA_PREMIUM_LLM_SETTINGS_FILE: join(dir, "absent.json") })).toBe(false);
    const bad = join(dir, "bad.json");
    writeFileSync(bad, "{");
    expect(premiumChatConsented({ PRAXIA_PREMIUM_LLM_SETTINGS_FILE: bad })).toBe(false);
    writeFileSync(bad, JSON.stringify({ version: 2, cloudLlmConsent: true }));
    expect(premiumChatConsented({ PRAXIA_PREMIUM_LLM_SETTINGS_FILE: bad })).toBe(false);
  });
});

describe("RoutingLlmClient.premiumEgress", () => {
  const local = {} as ServerLlmClient;
  it("moteur local + Premium consenti ⇒ true ; moteur en ligne (OpenRouter) ⇒ false", () => {
    const base = { baseUrl: "http://127.0.0.1:1/v1", modelId: "m", numCtx: 1 };
    const onLocal = new RoutingLlmClient({ local, resolve: () => ({ kind: "local", ...base }), premiumEgress: () => true });
    expect(onLocal.premiumEgress()).toBe(true);
    const onOnline = new RoutingLlmClient({
      local,
      resolve: () => ({ kind: "online", providerId: "openrouter", apiKey: "k", source: "settings", ...base }),
      premiumEgress: () => true,
    });
    expect(onOnline.premiumEgress()).toBe(false);
    const noPremium = new RoutingLlmClient({ local, resolve: () => ({ kind: "local", ...base }) });
    expect(noPremium.premiumEgress()).toBe(false);
  });
});
