// Migration boot idempotente : ré-encode tout search.sqlite plaintext résiduel
// (installs antérieurs au chiffrement-au-repos) en chiffré. Pattern calqué sur
// le sweep legacy des chunk-vectors (cases/encrypted-index-db.ts). Best-effort
// par fichier : un échec n'interrompt pas le boot.
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

import { encryptLegalPackDbInPlace, isPlaintextSqlite } from "@praxia/legal-knowledge";

import { freeDiskBytes as defaultFreeDiskBytes, hasRoomToEncryptInPlace } from "./legal-pack-disk.js";
import { formatBytes } from "./format-units";

async function pathExists(p: string): Promise<boolean> {
  return (await stat(p).catch(() => null)) !== null;
}

async function listDirs(p: string): Promise<string[]> {
  const entries = await readdir(p, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory()).map((e) => e.name);
}

/**
 * Scanne `<dataRoot>/legal-knowledge/active/<jid>/` (Cœur) et ses sous-dossiers
 * de paliers (`<jid>/<tier>/search.sqlite`) ; chaque index plaintext est
 * ré-encodé chiffré. `rollback/` et `staging/` sont volontairement ignorés
 * (jetés/recréés au prochain cycle). Idempotent.
 */
export async function migrateLegalPackEncryption(input: {
  dataRoot: string;
  keyHex: string;
  /** Injectable pour les tests ; défaut = statfs réel sur le volume du dataRoot. */
  freeDiskBytes?: (dir: string) => Promise<number>;
}): Promise<{ migrated: string[]; skipped: string[] }> {
  const activeRoot = join(input.dataRoot, "legal-knowledge", "active");
  const freeDiskBytes = input.freeDiskBytes ?? defaultFreeDiskBytes;
  const migrated: string[] = [];
  const skipped: string[] = [];
  if (!(await pathExists(activeRoot))) return { migrated, skipped };

  for (const jid of await listDirs(activeRoot)) {
    const jidDir = join(activeRoot, jid);
    const candidates = [join(jidDir, "search.sqlite")];
    // Paliers additionnels : <jid>/<tier>/search.sqlite.
    for (const sub of await listDirs(jidDir)) {
      candidates.push(join(jidDir, sub, "search.sqlite"));
    }
    for (const indexPath of candidates) {
      if (!(await pathExists(indexPath))) continue;
      if (!isPlaintextSqlite(indexPath)) continue; // déjà chiffré → no-op
      // Garde disque AVANT le rekey : `encryptLegalPackDbInPlace` fait un
      // `PRAGMA hexrekey` dont le journal de rollback grossit jusqu'à ~la taille de
      // la base. Sur un disque juste, ce transitoire saturait à ~0 et CORROMPAIT
      // l'index (footgun #1 de l'audit, non couvert par #280 qui ne gardait que le
      // chemin palier). Sans la place, on SUPPRIME l'index plaintext (jamais de
      // rekey qui sature) → recherche via streaming chunks.jsonl, l'index sera
      // rebâti/re-téléchargé chiffré quand l'espace revient. Jamais de données
      // juridiques en clair laissées au repos non plus.
      const dbBytes = (await stat(indexPath)).size;
      const free = await freeDiskBytes(input.dataRoot);
      if (!hasRoomToEncryptInPlace(dbBytes, free)) {
        await rm(indexPath, { force: true }).catch(() => undefined);
        skipped.push(indexPath);
        console.warn(
          `[legal-pack] sweep : index ${indexPath} non chiffrable sans saturer ` +
            `(${formatBytes(free, { round: "down" })} libres, base ${formatBytes(dbBytes, { round: "up" })} ` +
            `+ journal de rekey) → supprimé, recherche via streaming chunks.jsonl.`,
        );
        continue;
      }
      try {
        encryptLegalPackDbInPlace(indexPath, input.keyHex);
        migrated.push(indexPath);
      } catch (error) {
        // Logge UNIQUEMENT le message (jamais l'objet error entier) : une exception
        // SQLCipher peut chaîner dans .cause/.stack des octets de clé hexrekey.
        const reason = error instanceof Error ? error.message : String(error);
        console.error(`[legal-pack] migration encryption failed for ${indexPath}: ${reason}`);
      }
    }
  }
  return { migrated, skipped };
}
