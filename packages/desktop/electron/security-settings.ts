// Préférences de sécurité locales (non secrètes) : activation + délai du
// verrouillage auto. Stockées en clair dans userData (comme legal-settings.json)
// — ce ne sont pas des secrets, juste des préférences d'ergonomie du verrouillage.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface PraxiaSecuritySettings {
  version: 1;
  /** Verrouillage auto activé ? Opt-in : désactivé par défaut. */
  autoLockEnabled: boolean;
  /** Délai d'inactivité avant verrouillage auto, en minutes. */
  idleLockMinutes: number;
}

const CONFIG_FILENAME = "security-settings.json";
export const DEFAULT_AUTO_LOCK_ENABLED = false;
export const DEFAULT_IDLE_LOCK_MINUTES = 15;
const MIN_MINUTES = 1;
const MAX_MINUTES = 120;

export function clampIdleLockMinutes(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_IDLE_LOCK_MINUTES;
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(value)));
}

function defaults(): PraxiaSecuritySettings {
  return {
    version: 1,
    autoLockEnabled: DEFAULT_AUTO_LOCK_ENABLED,
    idleLockMinutes: DEFAULT_IDLE_LOCK_MINUTES,
  };
}

export function loadSecuritySettings(configDir: string): PraxiaSecuritySettings {
  const configPath = join(configDir, CONFIG_FILENAME);
  if (!existsSync(configPath)) return defaults();
  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<PraxiaSecuritySettings>;
    if (parsed.version !== 1) return defaults();
    return {
      version: 1,
      // Champ absent (fichier d'avant l'opt-in) → désactivé par défaut.
      autoLockEnabled:
        typeof parsed.autoLockEnabled === "boolean" ? parsed.autoLockEnabled : DEFAULT_AUTO_LOCK_ENABLED,
      idleLockMinutes:
        typeof parsed.idleLockMinutes === "number"
          ? clampIdleLockMinutes(parsed.idleLockMinutes)
          : DEFAULT_IDLE_LOCK_MINUTES,
    };
  } catch {
    return defaults();
  }
}

function writeSettings(configDir: string, settings: PraxiaSecuritySettings): void {
  writeFileSync(join(configDir, CONFIG_FILENAME), JSON.stringify(settings, null, 2), { mode: 0o600 });
}

export function saveIdleLockMinutes(configDir: string, minutes: number): PraxiaSecuritySettings {
  const next: PraxiaSecuritySettings = {
    ...loadSecuritySettings(configDir),
    idleLockMinutes: clampIdleLockMinutes(minutes),
  };
  writeSettings(configDir, next);
  return next;
}

export function saveAutoLockEnabled(configDir: string, enabled: boolean): PraxiaSecuritySettings {
  const next: PraxiaSecuritySettings = {
    ...loadSecuritySettings(configDir),
    autoLockEnabled: enabled,
  };
  writeSettings(configDir, next);
  return next;
}
