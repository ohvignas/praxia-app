import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { loadPremiumLlmSettings, saveCloudLlmConsent } from "../electron/premium-llm-settings";

describe("premium-llm-settings", () => {
  it("defaults cloud-LLM consent to false when no file exists", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-premium-llm-"));

    expect(loadPremiumLlmSettings(configDir)).toMatchObject({
      version: 1,
      cloudLlmConsent: false,
    });
  });

  it("round-trips the consent: save(true) then load() === true", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-premium-llm-"));

    saveCloudLlmConsent(true, configDir);

    expect(loadPremiumLlmSettings(configDir).cloudLlmConsent).toBe(true);
  });

  it("returns the default false on a corrupt JSON file, without throwing", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-premium-llm-"));
    writeFileSync(path.join(configDir, "premium-llm-settings.json"), "{ not valid json", "utf8");

    expect(() => loadPremiumLlmSettings(configDir)).not.toThrow();
    expect(loadPremiumLlmSettings(configDir).cloudLlmConsent).toBe(false);
  });
});
