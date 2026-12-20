// Préférence de consentement locale (non secrète) : autoriser l'envoi de texte
// pseudonymisé vers le LLM cloud souverain. Stockée en clair dans userData
// (comme security-settings.json) — ce n'est pas un secret, juste un choix de
// confidentialité. Par défaut OFF (le cloud n'est jamais sollicité sans accord).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface PraxiaPremiumLlmSettings {
  version: 1;
  /** Autorisation d'envoyer du texte pseudonymisé au LLM cloud souverain. */
  cloudLlmConsent: boolean;
}

/** Nom du fichier de consentement (le backend le relit pour écrire la vraie destination à l'audit). */
export const PREMIUM_LLM_SETTINGS_FILENAME = "premium-llm-settings.json";
const CONFIG_FILENAME = PREMIUM_LLM_SETTINGS_FILENAME;

function defaults(): PraxiaPremiumLlmSettings {
  return { version: 1, cloudLlmConsent: false };
}

function resolveConfigDir(configDir?: string): string {
  if (configDir) return configDir;
  // Résolution paresseuse d'Electron : seul le runtime de l'app charge ce chemin,
  // les tests passent toujours un répertoire explicite (jamais d'import electron).
  const { app } = require("electron") as typeof import("electron");
  return app.getPath("userData");
}

export function loadPremiumLlmSettings(configDir?: string): PraxiaPremiumLlmSettings {
  const configPath = join(resolveConfigDir(configDir), CONFIG_FILENAME);
  if (!existsSync(configPath)) return defaults();
  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<PraxiaPremiumLlmSettings>;
    if (parsed.version !== 1) return defaults();
    return {
      version: 1,
      cloudLlmConsent: typeof parsed.cloudLlmConsent === "boolean" ? parsed.cloudLlmConsent : false,
    };
  } catch {
    return defaults();
  }
}

export function saveCloudLlmConsent(consent: boolean, configDir?: string): void {
  const dir = resolveConfigDir(configDir);
  const next: PraxiaPremiumLlmSettings = {
    ...loadPremiumLlmSettings(dir),
    version: 1,
    cloudLlmConsent: !!consent,
  };
  writeFileSync(join(dir, CONFIG_FILENAME), JSON.stringify(next, null, 2), { mode: 0o600 });
}
