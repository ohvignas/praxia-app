// Intention d'effacer une clé de fournisseur en ligne, persistée HORS du coffre (userData, mode 600), SANS la clé :
// seulement les identifiants des fournisseurs dont l'effacement n'est pas encore confirmé. Relue au démarrage par le
// principal (blocage et message gardés) et à chaque résolution du moteur par le backend (PRAXIA_ONLINE_PENDING_CLEAR_FILE).
// Fail-closed : un fichier présent mais illisible interdit tous les fournisseurs.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { isOnlineProviderId, ONLINE_PROVIDER_IDS, type OnlineProviderId } from "@praxia/model-selector/public";

import type { PendingClearStore } from "./online-provider-ipc";

const FILENAME = "online-provider-pending-clear.json";

export function pendingClearPath(userDataDir: string): string {
  return join(userDataDir, FILENAME);
}

export function createPendingClearStore(userDataDir: string): PendingClearStore {
  const file = pendingClearPath(userDataDir);
  return {
    load() {
      let raw: string;
      try {
        raw = readFileSync(file, "utf8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
        return [...ONLINE_PROVIDER_IDS];
      }
      try {
        const parsed = JSON.parse(raw) as { version?: unknown; pendingClear?: unknown };
        if (parsed.version !== 1 || !Array.isArray(parsed.pendingClear) || !parsed.pendingClear.every(isOnlineProviderId)) {
          return [...ONLINE_PROVIDER_IDS];
        }
        return [...new Set(parsed.pendingClear as OnlineProviderId[])];
      } catch {
        return [...ONLINE_PROVIDER_IDS];
      }
    },
    save(ids) {
      // Écriture atomique : un fichier à moitié écrit serait lu comme illisible (tout interdit).
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: 1, pendingClear: [...new Set(ids)] }), { mode: 0o600 });
      renameSync(tmp, file);
    },
  };
}
