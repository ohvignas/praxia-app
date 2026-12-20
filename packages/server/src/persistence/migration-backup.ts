import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  linkSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { openEncryptedDb } from "@praxia/storage";

/**
 * Nombre de sauvegardes de migration conservées à côté de la base : la copie du jour et la précédente. Chaque
 * copie pèse une base complète ; plus de deux n'apporte rien et remplit le disque de l'avocat.
 */
export const MIGRATION_BACKUPS_TO_KEEP = 2;

/** Type du message envoyé au processus principal (canal IPC du processus fils) pendant une migration de base. */
export const MIGRATION_STATUS_MESSAGE = "praxia:migration-status";

export type MigrationEvent =
  | { state: "started"; fromVersion: number }
  | { state: "done" }
  | { state: "failed"; code: PraxiaMigrationErrorCode; userMessage: string }
  /** Build d'essai sur la vraie base : la migration attend l'accord explicite de l'avocat (rien n'a été touché). */
  | { state: "consent-required"; fromVersion: number; toVersion: number }
  /** Base existante qui refuse la clé (autre coffre, autre sel) : rien n'a été modifié. */
  | { state: "open-failed"; code: "wrong_key" };

/** Espace disque insuffisant pour écrire la copie de sécurité : on ne touche à rien. */
export class InsufficientDiskSpaceError extends Error {
  constructor(
    public readonly neededBytes: number,
    public readonly availableBytes: number,
  ) {
    super(`espace disque insuffisant pour la sauvegarde : ${String(neededBytes)} octets nécessaires, ${String(availableBytes)} disponibles`);
    this.name = "InsufficientDiskSpaceError";
  }
}

export type PraxiaMigrationErrorCode = "backup_failed" | "migration_failed" | "db_missing" | "consent_required";

export interface PraxiaMigrationErrorInit {
  code: PraxiaMigrationErrorCode;
  fromVersion: number;
  backupPath: string | null;
  restored: boolean;
  /** La base rouverte après l'échec est intacte (ancienne version, même schéma, quick_check ok) : rien recopié. */
  intact?: boolean;
  /** `db_missing` : copies trouvées à côté de la base absente. */
  siblings?: string[];
  cause: unknown;
}

/**
 * Échec de la mise à jour de la base. `userMessage` est destiné à l'avocat (français, sans jargon) ;
 * `message` porte le détail technique pour les journaux.
 */
export class PraxiaMigrationError extends Error {
  public readonly code: PraxiaMigrationErrorCode;
  public readonly fromVersion: number;
  public readonly backupPath: string | null;
  public readonly restored: boolean;
  public readonly intact: boolean;
  public readonly userMessage: string;
  public override readonly cause: unknown;

  constructor(init: PraxiaMigrationErrorInit) {
    const detail = init.cause instanceof Error ? init.cause.message : String(init.cause);
    super(`[praxia-db] ${init.code} (schéma v${String(init.fromVersion)}) : ${detail}`);
    this.name = "PraxiaMigrationError";
    this.code = init.code;
    this.fromVersion = init.fromVersion;
    this.backupPath = init.backupPath;
    this.restored = init.restored;
    this.intact = init.intact ?? false;
    this.cause = init.cause;
    this.userMessage = userMessageFor(init);
  }
}

function userMessageFor(init: PraxiaMigrationErrorInit): string {
  const copie = init.backupPath === null ? "" : basename(init.backupPath);
  if (init.code === "db_missing") {
    return (
      "Praxia ne trouve plus votre base de données, mais des copies de vos données sont présentes à côté " +
      `(${(init.siblings ?? []).join(", ")}). Praxia ne crée pas de base vide par-dessus. ` +
      "Ne supprimez rien et contactez le support en indiquant ce message."
    );
  }
  if (init.code === "consent_required") {
    return (
      "Ce build d'essai doit mettre à jour le format de votre vraie base de données. " +
      "Rien n'a été modifié : la mise à jour n'a lieu qu'avec votre accord explicite."
    );
  }
  if (init.code === "backup_failed") {
    if (init.cause instanceof InsufficientDiskSpaceError) {
      const missingGb = Math.ceil((init.cause.neededBytes - init.cause.availableBytes) / 1e8) / 10;
      return (
        "Praxia n'a pas pu mettre à jour vos données : il n'y a pas assez d'espace disque pour la sauvegarde de sécurité préalable. " +
        `Vos données n'ont pas été modifiées. Libérez au moins ${missingGb.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Go ` +
        "d'espace disque puis relancez Praxia."
      );
    }
    return (
      "Praxia n'a pas pu mettre à jour vos données : la sauvegarde de sécurité préalable a échoué. " +
      "Vos données n'ont pas été modifiées. Vérifiez l'espace disque disponible puis relancez Praxia ; " +
      "si le problème persiste, contactez le support."
    );
  }
  if (init.intact) {
    return (
      "La mise à jour de vos données a échoué ; vos données n'ont pas été modifiées. " +
      "Relancez Praxia ; si le problème persiste, contactez le support en indiquant ce message. " +
      `Une copie de sauvegarde est conservée à côté de votre base (${copie}).`
    );
  }
  if (init.restored) {
    return (
      "La mise à jour de vos données a échoué ; vos données ont été restaurées telles qu'avant. " +
      "Relancez Praxia ; si le problème persiste, contactez le support en indiquant ce message. " +
      `Une copie de sauvegarde est conservée à côté de votre base (${copie}).`
    );
  }
  return (
    "La mise à jour de vos données a échoué et la restauration automatique n'a pas abouti. " +
    `Ne supprimez rien : une copie de sauvegarde de vos données est conservée à côté de votre base (${copie}). ` +
    "Contactez le support."
  );
}

function backupStamp(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

export interface BackupOptions {
  /** Octets libres sur le volume du dossier de la base (injectable pour les tests). */
  freeBytes?: (dir: string) => number;
  /** Point d'injection de test : appelé sur la copie TEMPORAIRE, avant sa vérification. */
  afterCopy?: (tmpPath: string) => void;
  /** Point d'injection de test : écriture sur disque de l'entrée du dossier. */
  fsyncDir?: (dir: string) => void;
  /** Point d'injection de test : le dossier accepte-t-il les liens durs (sinon la restauration fait une 3e copie). */
  hardLinks?: (dir: string) => boolean;
}

function defaultFreeBytes(dir: string): number {
  const s = statfsSync(dir);
  return Number(s.bavail) * Number(s.bsize);
}

function fileSize(p: string): number {
  try {
    return statSync(p).size;
  } catch {
    return 0;
  }
}

/**
 * Octets nécessaires pour une base de `sizeBytes` : la copie de sauvegarde PLUS la migration elle-même (journal
 * de transaction, pages réécrites, ou copie temporaire d'une restauration) — deux fois la base, avec 5 % et
 * 64 Mio de marge. Les `.failed-*` et anciennes copies déjà présents occupent l'espace libre mesuré : ils sont
 * donc déjà comptés. Les `.failed-*` ne sont jamais purgés automatiquement (pièces pour le support).
 */
export function bytesNeededFor(sizeBytes: number): number {
  return Math.ceil(sizeBytes * 2 * 1.05) + 64 * 1024 * 1024;
}

/**
 * Sans lien dur dans le dossier, une restauration garde la base en place par une COPIE (keepAside) : une troisième
 * fois la base, comptée en plus.
 */
function bytesNeeded(dbPath: string, hardLinks: boolean): number {
  const size = fileSize(dbPath) + fileSize(`${dbPath}-wal`);
  return bytesNeededFor(size) + (hardLinks ? 0 : Math.ceil(size * 1.05));
}

/** Essai réel d'un lien dur dans le dossier (fichier sonde vide, supprimé aussitôt). */
function dirSupportsHardLinks(dir: string): boolean {
  const probe = join(dir, `.praxia-link-probe-${String(process.pid)}`);
  try {
    writeFileSync(probe, "");
    linkSync(probe, `${probe}.link`);
    return true;
  } catch {
    return false;
  } finally {
    rmSync(probe, { force: true });
    rmSync(`${probe}.link`, { force: true });
  }
}

/**
 * Écrit sur disque le contenu du fichier, puis l'entrée du dossier : un renommage survit à une coupure.
 * Limite connue : Node n'expose pas F_FULLFSYNC ; sous macOS `fsync` vide les tampons du système mais pas
 * forcément le cache du disque. Une coupure de courant pile au mauvais moment reste un risque résiduel.
 */
function fsyncPath(p: string): void {
  const fd = openSync(p, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Copie chiffrée, mais lisible par le seul propriétaire ; écrite sur disque avant d'être renommée. */
function sealFile(p: string): void {
  chmodSync(p, 0o600);
  fsyncPath(p);
}

/**
 * Écriture sur disque de l'entrée du dossier, au mieux : certains systèmes de fichiers la refusent (EINVAL,
 * ENOTSUP…). Le renommage est déjà fait et le fichier lui-même est déjà écrit : un refus ici ne fait pas de la
 * copie vérifiée un échec (m6).
 */
function syncDirBestEffort(dir: string, fsyncDir: (dir: string) => void = fsyncPath): void {
  try {
    fsyncDir(dir);
  } catch (err) {
    // Risque résiduel limité à une coupure de courant juste après : voir la limite de `fsyncPath`. Tracé (code
    // d'erreur seul, pas de chemin) pour qu'un volume qui le refuse toujours se voie dans les journaux.
    process.stderr.write(`[praxia] fsync du dossier refusé (${(err as NodeJS.ErrnoException).code ?? "erreur"}) : renommage fait, durabilité au mieux\n`);
  }
}

function renameDurably(from: string, to: string, fsyncDir?: (dir: string) => void): void {
  renameSync(from, to);
  syncDirBestEffort(dirname(to), fsyncDir);
}

/** Empreinte du contenu de la base (taille + SHA-256 complet) : une copie n'est réutilisée que pour ce contenu exact. */
function contentFingerprint(p: string): string {
  const hash = createHash("sha256");
  const fd = openSync(p, "r");
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    for (let n = readSync(fd, buf, 0, buf.length, null); n > 0; n = readSync(fd, buf, 0, buf.length, null)) {
      hash.update(buf.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
  return `${String(fileSize(p))}:${hash.digest("hex")}`;
}

/**
 * Fichier voisin d'une copie de migration (JSON) : `db` = empreinte de la base au moment de la copie, `copy` =
 * empreinte de la copie elle-même une fois vérifiée. L'ancien format (une seule empreinte) n'est jamais réutilisé.
 */
function sourceFingerprintPath(backupPath: string): string {
  return `${backupPath}.source`;
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM : le processus existe (autre utilisateur). ESRCH : il n'existe plus.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Copies de restauration laissées par un arrêt en pleine restauration (`<fichier>.restore-<pid>`, pid mort). */
export function removeStaleRestoreCopies(dbPath: string): void {
  const dir = dirname(dbPath);
  const prefix = `${basename(dbPath)}.restore-`;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const pid = e.name.slice(prefix.length);
    if (e.isFile() && e.name.startsWith(prefix) && /^\d+$/.test(pid) && !processAlive(Number(pid))) {
      rmSync(join(dir, e.name), { force: true });
    }
  }
}

/**
 * Copie chiffrée cohérente de la base (VACUUM INTO : même clé, jamais de clair), nommée
 * `<fichier>.backup-v<version source>-<horodatage UTC>`.
 *
 * Écrite sous un nom TEMPORAIRE (`….partial`), ROUVERTE avec la clé et vérifiée (`integrity_check` +
 * `user_version` attendu), puis seulement renommée : un arrêt en pleine copie (grosse base, processus tué)
 * ne laisse jamais un fichier partiel nommé comme une sauvegarde valide. Ne remplace jamais une sauvegarde
 * existante : si le nom de la seconde est pris, on prend la seconde suivante. Refuse (sans rien écrire) si
 * l'espace disque est insuffisant. Lève si la copie n'est pas fiable ; la copie partielle est supprimée.
 */
export function createVerifiedBackup(
  db: DatabaseType,
  dbPath: string,
  key: Buffer | Uint8Array,
  fromVersion: number,
  options: BackupOptions = {},
): string {
  const dir = dirname(dbPath);
  const prefix = `${basename(dbPath)}.backup-`;
  // Restes d'une copie interrompue lors d'un lancement précédent.
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isFile() && e.name.startsWith(prefix) && e.name.endsWith(".partial")) rmSync(join(dir, e.name), { force: true });
  }
  const needed = bytesNeeded(dbPath, (options.hardLinks ?? dirSupportsHardLinks)(dir));
  const available = (options.freeBytes ?? defaultFreeBytes)(dir);
  if (available < needed) throw new InsufficientDiskSpaceError(needed, available);

  const t0 = Date.now();
  let dest: string;
  for (let n = 0; ; n++) {
    dest = join(dir, `${prefix}v${String(fromVersion)}-${backupStamp(new Date(t0 + n * 1000))}`);
    if (!existsSync(dest)) break;
  }
  const tmp = `${dest}.partial`;
  // Base non modifiée pendant la copie (aucune écriture avant la migration) : son empreinte est celle de la copie.
  const source = existsSync(`${dbPath}-wal`) || existsSync(`${dbPath}-journal`) ? null : contentFingerprint(dbPath);
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    options.afterCopy?.(tmp);
    const copy = openEncryptedDb({ path: tmp, key, readonly: true });
    try {
      const integrity = copy.pragma("integrity_check", { simple: true });
      const version = copy.pragma("user_version", { simple: true });
      if (integrity !== "ok") throw new Error(`integrity_check de la sauvegarde : ${String(integrity)}`);
      if (version !== fromVersion) {
        throw new Error(`user_version de la sauvegarde : ${String(version)} (attendu ${String(fromVersion)})`);
      }
    } finally {
      copy.close();
    }
    sealFile(tmp);
    renameDurably(tmp, dest, options.fsyncDir);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  // Sans empreinte (écriture impossible, journal présent), la copie reste valide mais ne sera jamais réutilisée.
  if (source !== null) {
    try {
      writeFileSync(sourceFingerprintPath(dest), JSON.stringify({ db: source, copy: contentFingerprint(dest) }), { mode: 0o600 });
    } catch {
      rmSync(sourceFingerprintPath(dest), { force: true });
    }
  }
  return dest;
}

/**
 * Copie de migration de `fromVersion` la plus récente, si la base (et son `-wal`) n'a pas été modifiée depuis
 * qu'elle a été écrite. La date ne suffit pas à dire la base inchangée (m7) : il faut aussi que son contenu ait
 * exactement l'empreinte relevée au moment de la copie, et aucun journal en cours. Le nom ne suffit pas non plus
 * à dire la COPIE intacte (elle a pu être tronquée ou abîmée depuis) : sa taille et son empreinte doivent être
 * celles relevées après sa vérification, et elle doit se rouvrir avec la clé (`user_version` = `fromVersion`,
 * `quick_check` = ok). Sinon : null, et l'appelant refait une copie.
 */
export function reusableBackup(dbPath: string, fromVersion: number, key: Buffer | Uint8Array): string | null {
  const dir = dirname(dbPath);
  const prefix = `${basename(dbPath)}.backup-v${String(fromVersion)}-`;
  const latest = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.startsWith(prefix) && /^\d{8}T\d{6}Z$/.test(e.name.slice(prefix.length)))
    .map((e) => e.name)
    .sort()
    .pop();
  if (latest === undefined) return null;
  const backup = join(dir, latest);
  const dbMtime = Math.max(mtimeMs(dbPath), mtimeMs(`${dbPath}-wal`));
  if (mtimeMs(backup) < dbMtime) return null;
  if (existsSync(`${dbPath}-wal`) || existsSync(`${dbPath}-journal`)) return null;
  let recorded: { db?: unknown; copy?: unknown };
  try {
    recorded = JSON.parse(readFileSync(sourceFingerprintPath(backup), "utf8")) as { db?: unknown; copy?: unknown };
  } catch {
    return null;
  }
  if (typeof recorded !== "object" || recorded === null) return null;
  if (recorded.db !== contentFingerprint(dbPath) || recorded.copy !== contentFingerprint(backup)) return null;
  try {
    const copy = openEncryptedDb({ path: backup, key, readonly: true });
    try {
      if (copy.pragma("user_version", { simple: true }) !== fromVersion) return null;
      if (copy.pragma("quick_check", { simple: true }) !== "ok") return null;
    } finally {
      copy.close();
    }
  } catch {
    return null;
  }
  return backup;
}

function mtimeMs(p: string): number {
  try {
    return statSync(p).mtimeMs;
  } catch {
    return 0;
  }
}

/**
 * Remet le fichier de base dans l'état de la sauvegarde : copie vers un fichier temporaire voisin puis
 * renommage atomique (le fichier d'origine n'est jamais laissé à moitié écrit). La base en place n'est pas
 * perdue : un lien dur `<fichier>.failed-<horodatage UTC>` la garde (pour le support), puis la copie la
 * remplace d'un seul renommage : à aucun moment le fichier de base n'est absent (un arrêt entre deux étapes
 * ne peut pas faire créer une base vide au lancement suivant).
 *
 * Pas de verrou single-instance dans l'app (CLAUDE.md §6) : l'appelant a déjà fermé SA connexion, donc un
 * `-journal`, `-wal` ou `-shm` encore présent trahit un autre processus qui utilise la base. On refuse alors
 * de renommer par-dessus (la sauvegarde reste intacte à côté). Ce garde-fou n'est pas un verrou : deux
 * instances lancées en même temps restent un risque, à traiter par un verrou d'instance.
 */
export function restoreDbBackup(
  dbPath: string,
  backupPath: string,
  /** Points d'injection de test : `beforeReplace` après la mise de côté de la base, `link` à la place de `linkSync`. */
  hooks: {
    beforeReplace?: () => void;
    link?: (existing: string, target: string) => void;
    /** Copie de repli de la base mise de côté (sans lien dur), à la place de `copyFileSync`. */
    copy?: (from: string, to: string) => void;
  } = {},
): void {
  const sidecars = ["-journal", "-wal", "-shm"].map((suffix) => `${dbPath}${suffix}`).filter((p) => existsSync(p));
  if (sidecars.length > 0) {
    throw new Error(`restauration refusée : la base semble utilisée par un autre processus (${sidecars.map((p) => basename(p)).join(", ")})`);
  }
  const tmp = `${dbPath}.restore-${String(process.pid)}`;
  try {
    copyFileSync(backupPath, tmp);
    sealFile(tmp);
    if (existsSync(dbPath)) {
      let failed: string;
      for (let n = 0; ; n++) {
        failed = `${dbPath}.failed-${backupStamp(new Date(Date.now() + n * 1000))}`;
        if (!existsSync(failed)) break;
      }
      keepAside(dbPath, failed, hooks.link ?? linkSync, hooks.copy ?? copyFileSync);
    }
    hooks.beforeReplace?.();
    renameDurably(tmp, dbPath);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

/** Systèmes de fichiers sans lien dur (exFAT, certains volumes réseau) : la copie remplace le lien. */
const NO_HARD_LINK = new Set(["EPERM", "EXDEV", "ENOTSUP", "ENOSYS", "EOPNOTSUPP", "EMLINK"]);

/**
 * Garde la base en place sous `failed` : lien dur (même inode, instantané) ; sinon (m3) copie écrite sur disque
 * sous `….partial`, 0600, puis renommée : un arrêt en pleine copie ne laisse jamais un `.failed-*` partiel.
 * Toute autre erreur remonte : la restauration est refusée, la base en place n'est pas touchée.
 */
function keepAside(
  dbPath: string,
  failed: string,
  link: (existing: string, target: string) => void,
  copy: (from: string, to: string) => void,
): void {
  try {
    link(dbPath, failed);
  } catch (err) {
    if (!NO_HARD_LINK.has((err as NodeJS.ErrnoException).code ?? "")) throw err;
    const partial = `${failed}.partial`;
    try {
      copy(dbPath, partial);
      sealFile(partial);
      renameSync(partial, failed);
    } catch (copyErr) {
      rmSync(partial, { force: true });
      throw copyErr;
    }
  }
  syncDirBestEffort(dirname(failed));
}

/**
 * Rotation des sauvegardes de migration (ce motif de nom uniquement), `keep` au plus. `protectedPath` (la copie
 * qu'on vient de faire) n'est jamais supprimée et compte parmi les `keep` : le tri par horodatage d'horloge ne
 * doit pas pouvoir l'effacer (horloge reculée, sauvegardes datées du futur). Le reste de la place va, version
 * source la plus récente d'abord, à la PLUS ANCIENNE copie de chaque version : après plusieurs essais ratés,
 * c'est elle qui garde l'état d'avant la première tentative.
 */
export function pruneMigrationBackups(
  dbPath: string,
  keep: number = MIGRATION_BACKUPS_TO_KEEP,
  protectedPath?: string,
): void {
  const prefix = `${basename(dbPath)}.backup-`;
  const dir = dirname(dbPath);
  const backups = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.startsWith(prefix))
    .flatMap((e) => {
      const m = /^v(\d+)-(\d{8}T\d{6}Z)$/.exec(e.name.slice(prefix.length));
      return m ? [{ name: e.name, version: Number(m[1]), stamp: m[2]! }] : [];
    })
    // Version la plus récente d'abord ; à version égale, la plus ancienne copie d'abord.
    .sort((a, b) => (a.version !== b.version ? b.version - a.version : a.stamp.localeCompare(b.stamp) || a.name.localeCompare(b.name)));
  const protectedName = protectedPath === undefined ? null : basename(protectedPath);
  const kept = new Set<string>(protectedName === null ? [] : [protectedName]);
  const seenVersions = new Set<number>();
  for (const b of backups) {
    if (kept.size >= keep) break;
    if (seenVersions.has(b.version)) continue;
    seenVersions.add(b.version);
    kept.add(b.name);
  }
  for (const b of backups) {
    if (kept.has(b.name)) continue;
    rmSync(join(dir, b.name), { force: true });
    rmSync(sourceFingerprintPath(join(dir, b.name)), { force: true });
  }
}
