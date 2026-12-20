import { existsSync, renameSync, rmSync } from "node:fs";

export interface SafeReplaceResult {
  restored: true;
  hadPrevious: boolean;
  /** Path of the kept backup of the previous DB (empty string if there was none). */
  backupPath: string;
}

/**
 * Remplace `dbPath` par `incomingPath` de façon sûre :
 *  1. valide que `incomingPath` existe (sinon throw, rien n'est touché) ;
 *  2. déplace l'actuel `dbPath` vers `${dbPath}.bak` (écrase un .bak périmé) ;
 *  3. déplace `incomingPath` vers `dbPath` ; en cas d'échec, restaure depuis le .bak.
 * Ne supprime JAMAIS l'original sans `.bak` recouvrable.
 */
export function safeReplaceDb(input: { dbPath: string; incomingPath: string }): SafeReplaceResult {
  const { dbPath, incomingPath } = input;
  if (!existsSync(incomingPath)) {
    throw new Error("[vault-restore] incoming snapshot not found — aborting, live DB untouched");
  }
  const backupPath = `${dbPath}.bak`;
  const hadPrevious = existsSync(dbPath);
  if (hadPrevious) {
    if (existsSync(backupPath)) rmSync(backupPath, { force: true });
    renameSync(dbPath, backupPath);
  }
  try {
    renameSync(incomingPath, dbPath);
  } catch (err) {
    // Rollback : restaurer l'original depuis le .bak.
    if (hadPrevious && existsSync(backupPath)) renameSync(backupPath, dbPath);
    throw err instanceof Error ? err : new Error(String(err));
  }
  return { restored: true, hadPrevious, backupPath: hadPrevious ? backupPath : "" };
}
