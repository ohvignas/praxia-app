import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { JurisdictionId } from "./legal-pack-manager";

export interface PraxiaLegalSettings {
  version: 1;
  selectedJurisdictionId: JurisdictionId | null;
  selectedAt: string | null;
  lastUpdateCheckAt: string | null;
  /** Dernière version pour laquelle l'utilisateur a été notifié (dédup de la notif). */
  lastNotifiedVersion: string | null;
  /** Dernière version de bandeau « nouveautés » fermée par l'utilisateur. */
  dismissedBannerVersion: string | null;
  /** Préférence : notifier (notif OS) des mises à jour de la bibliothèque. */
  notifyOnLibraryUpdate: boolean;
}

const CONFIG_FILENAME = "legal-settings.json";

export function isJurisdictionId(value: unknown): value is JurisdictionId {
  return (
    value === "FR" ||
    value === "CA-FED" ||
    value === "CA-QC" ||
    value === "US-FED" ||
    value === "US-CA" ||
    value === "US-NY"
  );
}

export function loadLegalSettings(configDir: string): PraxiaLegalSettings {
  const configPath = join(configDir, CONFIG_FILENAME);
  if (!existsSync(configPath)) return defaultLegalSettings();

  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<PraxiaLegalSettings>;
    if (parsed.version !== 1) return defaultLegalSettings();
    return {
      version: 1,
      selectedJurisdictionId: isJurisdictionId(parsed.selectedJurisdictionId)
        ? parsed.selectedJurisdictionId
        : null,
      selectedAt: typeof parsed.selectedAt === "string" ? parsed.selectedAt : null,
      lastUpdateCheckAt: typeof parsed.lastUpdateCheckAt === "string" ? parsed.lastUpdateCheckAt : null,
      lastNotifiedVersion:
        typeof parsed.lastNotifiedVersion === "string" ? parsed.lastNotifiedVersion : null,
      dismissedBannerVersion:
        typeof parsed.dismissedBannerVersion === "string" ? parsed.dismissedBannerVersion : null,
      notifyOnLibraryUpdate:
        typeof parsed.notifyOnLibraryUpdate === "boolean" ? parsed.notifyOnLibraryUpdate : true,
    };
  } catch {
    return defaultLegalSettings();
  }
}

export function saveLegalJurisdiction(configDir: string, jurisdictionId: JurisdictionId): PraxiaLegalSettings {
  const current = loadLegalSettings(configDir);
  const next: PraxiaLegalSettings = {
    ...current,
    selectedJurisdictionId: jurisdictionId,
    selectedAt: new Date().toISOString(),
  };
  writeLegalSettings(configDir, next);
  return next;
}

export function saveLegalUpdateCheck(configDir: string, at = new Date().toISOString()): PraxiaLegalSettings {
  const current = loadLegalSettings(configDir);
  const next: PraxiaLegalSettings = {
    ...current,
    lastUpdateCheckAt: at,
  };
  writeLegalSettings(configDir, next);
  return next;
}

export function saveLegalNotifiedVersion(configDir: string, version: string): PraxiaLegalSettings {
  const current = loadLegalSettings(configDir);
  const next: PraxiaLegalSettings = { ...current, lastNotifiedVersion: version };
  writeLegalSettings(configDir, next);
  return next;
}

export function saveDismissedBannerVersion(configDir: string, version: string): PraxiaLegalSettings {
  const current = loadLegalSettings(configDir);
  const next: PraxiaLegalSettings = { ...current, dismissedBannerVersion: version };
  writeLegalSettings(configDir, next);
  return next;
}

export function saveNotifyPreference(configDir: string, enabled: boolean): PraxiaLegalSettings {
  const current = loadLegalSettings(configDir);
  const next: PraxiaLegalSettings = { ...current, notifyOnLibraryUpdate: enabled };
  writeLegalSettings(configDir, next);
  return next;
}

function defaultLegalSettings(): PraxiaLegalSettings {
  return {
    version: 1,
    selectedJurisdictionId: null,
    selectedAt: null,
    lastUpdateCheckAt: null,
    lastNotifiedVersion: null,
    dismissedBannerVersion: null,
    notifyOnLibraryUpdate: true,
  };
}

function writeLegalSettings(configDir: string, settings: PraxiaLegalSettings): void {
  mkdirSync(configDir, { recursive: true });
  writeFileSync(join(configDir, CONFIG_FILENAME), JSON.stringify(settings, null, 2), "utf8");
}
