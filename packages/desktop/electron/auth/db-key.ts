// Orchestration de la clé de chiffrement de la DB (Plan 2 — Phase 2).
//
// Chaîne : phrase BIP39 → master key 32B (déterministe) → chiffrée par l'OS
// (safeStorage) sur disque → deriveKey(masterKeyHex, sel) → clé SQLCipher 32B
// → hex 64 caractères injecté dans `PRAXIA_DB_KEY` au spawn du backend.
//
// Sur disque on ne stocke QUE : la master key chiffrée (`praxia-master.key`)
// et le sel en clair (`praxia.salt`, non secret). La clé SQLCipher n'est
// JAMAIS écrite ; elle est re-dérivée à chaque déverrouillage. Le sel est aussi
// copié à côté de la base (`<dataRoot>/praxia.salt`) : sur un Mac neuf (ou après
// effacement du dossier de l'app), la phrase seule doit rouvrir la base.
//
// Ce module ne dépend pas d'Electron (testable hors Electron via un
// AuthOsProvider en mémoire). Le binding Touch ID est injecté par le caller.
import { randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { access, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  generateMnemonic,
  isValidMnemonic,
  mnemonicToMasterKey,
  type AuthOsProvider,
} from "@praxia/auth";
import { deriveKey, formatKeyForPragma, generateSalt } from "@praxia/storage";

const MASTER_KEY_FILE = "praxia-master.key";
const SALT_FILE = "praxia.salt";
/**
 * Sel d'une restauration pas encore prouvée. Le sel de ce Mac (`praxia.salt`) n'est remplacé qu'à la preuve
 * (`markRestoreVerified`) : une phrase d'un autre coffre ne doit pas l'écraser.
 */
const RESTORE_SALT_FILE = "praxia.salt.restore";
/** Phrase de récupération en attente de confirmation, chiffrée par l'OS. Supprimée à la confirmation. */
const PENDING_RECOVERY_FILE = "praxia-recovery-pending.bin";
/** Marqueur (non secret) : la phrase a été confirmée par l'avocat. */
const RECOVERY_CONFIRMED_FILE = "praxia-recovery.confirmed";
/**
 * Marqueur (non secret) d'un profil ancien : l'avocat a pris acte que la phrase n'est plus affichable. Distinct de la
 * confirmation : l'application ne prétend jamais qu'il a noté une phrase qu'elle n'a pas pu lui montrer.
 */
const RECOVERY_UNAVAILABLE_ACK_FILE = "praxia-recovery.unavailable-acknowledged";
/**
 * Marqueur (non secret) : une clé vient d'être restaurée depuis une phrase, sans preuve encore qu'elle ouvre la base.
 * Effacé dès que le serveur a ouvert la base ; tant qu'il est là, l'écran de restauration reste proposé au démarrage
 * (une phrase valide mais d'un autre coffre ne doit pas laisser l'avocat bloqué).
 */
const RESTORE_UNVERIFIED_FILE = "praxia-restore.unverified";
const PRIVATE_MODE = 0o600;
/** Longueur du sel (`generateSalt` de @praxia/storage). Un sel d'une autre longueur est tronqué ou étranger. */
const SALT_BYTES = 16;

export interface DbKeyResult {
  /** Clé SQLCipher 32 octets encodée hex (64 caractères) pour PRAXIA_DB_KEY. */
  readonly dbKeyHex: string;
  /** Sel (non secret, 16 octets) qui a réellement servi à dériver la clé : seul celui-ci est recopié après la preuve. */
  readonly salt: Buffer;
}

export interface SetupResult extends DbKeyResult {
  /** Phrase BIP39 24 mots — à afficher UNE fois pour la récupération. */
  readonly mnemonic: string;
}

/** Code transmis à l'interface : sel de la base introuvable, la phrase seule ne peut pas la rouvrir. */
export const SALT_MISSING = "salt_missing";

/**
 * Restauration impossible : ni `<dataRoot>/praxia.salt` ni le sel de ce Mac. Un sel neuf donnerait une autre clé
 * (la bonne phrase échouerait toujours) : on n'en crée jamais ici.
 */
export class SaltMissingError extends Error {
  readonly code = SALT_MISSING;
  constructor() {
    super("Le fichier praxia.salt est introuvable à côté de la base : la phrase seule ne peut pas la rouvrir.");
    this.name = "SaltMissingError";
  }
}

/**
 * Première installation : le dossier de données choisi n'existe plus (disque débranché) ou n'est pas accessible en
 * écriture. Refus AVANT toute écriture de clé : jamais de coffre sans son sel à côté de la base.
 */
export class DataRootUnavailableError extends Error {
  /** `cause` : l'erreur d'origine (disque plein, droits…), gardée pour le diagnostic. */
  constructor(cause?: unknown) {
    super("Le dossier de données Praxia est introuvable ou n'est pas accessible en écriture.", cause === undefined ? undefined : { cause });
    this.name = "DataRootUnavailableError";
  }
}

/** Code transmis à l'interface : base présente sans clé, restauration par la phrase de récupération. */
export const RESTORE_REQUIRED = "restore_required";

/**
 * Une base chiffrée existe mais pas de clé maître sur ce poste : une clé neuve ne l'ouvrirait pas (et la rendrait
 * irrécupérable aux yeux de l'avocat). Seule la phrase de récupération la rouvre.
 */
export class RestoreRequiredError extends Error {
  readonly code = RESTORE_REQUIRED;
  constructor() {
    super("Une base Praxia existe sans sa clé sur ce Mac : restaurez-la avec la phrase de récupération.");
    this.name = "RestoreRequiredError";
  }
}

/** Refus « restauration requise » transmis à l'interface comme un code (écran de restauration par la phrase). */
export async function unlessRestoreRequired<T>(run: () => Promise<T>): Promise<T | { ready: false; reason: typeof RESTORE_REQUIRED }> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof RestoreRequiredError) return { ready: false, reason: RESTORE_REQUIRED };
    throw err;
  }
}

export interface BootKeyResult extends DbKeyResult {
  /** Présente uniquement au premier démarrage (setup). */
  readonly mnemonic?: string;
}

export async function hasExistingKey(dir: string): Promise<boolean> {
  return fileExists(join(dir, MASTER_KEY_FILE));
}

export async function setupNewKey(input: {
  readonly dir: string;
  readonly provider: AuthOsProvider;
  /** Dossier de la base : le sel y est copié. */
  readonly dataRoot?: string | null;
}): Promise<SetupResult> {
  // Jamais d'écrasement : une clé existante chiffre peut-être une base (seule la phrase la rouvrirait).
  if (await hasExistingKey(input.dir)) {
    throw new Error("[praxia-desktop] une clé existe déjà dans ce dossier : setupNewKey ne l'écrase jamais");
  }
  const mnemonic = generateMnemonic();
  const masterKey = mnemonicToMasterKey(mnemonic);
  const salt = generateSalt();
  await mkdir(input.dir, { recursive: true });
  // La phrase en attente est écrite AVANT la clé maître : une coupure entre les deux ne laisse jamais un coffre
  // sans phrase lisible (au pire, pas de coffre du tout, et le prochain démarrage refait tout).
  await rm(join(input.dir, RECOVERY_CONFIRMED_FILE), { force: true });
  await writeFile(join(input.dir, PENDING_RECOVERY_FILE), await input.provider.encrypt(Buffer.from(mnemonic, "utf8")), {
    mode: PRIVATE_MODE,
  });
  await persistMasterKey(input.dir, input.provider, masterKey);
  await writeFileAtomic(join(input.dir, SALT_FILE), salt);
  await rm(join(input.dir, RESTORE_SALT_FILE), { force: true });
  await rm(join(input.dir, RESTORE_UNVERIFIED_FILE), { force: true });
  // Tout sel déjà présent à côté de la base est périmé (base supprimée, accueil interrompu) : toujours écrasé.
  try {
    await writeSaltToDataRoot(input.dataRoot, salt);
  } catch (err) {
    logDataRootFailure("sel non écrit à côté de la base", err);
    // Sel non écrit à côté de la base : la phrase seule ne la rouvrirait pas. Le coffre tout juste écrit est effacé
    // (le prochain démarrage refait tout), jamais laissé sans son sel.
    for (const file of [MASTER_KEY_FILE, PENDING_RECOVERY_FILE, SALT_FILE]) await rm(join(input.dir, file), { force: true });
    throw new DataRootUnavailableError(err);
  }
  return { mnemonic, dbKeyHex: deriveDbKeyHex(masterKey, salt), salt };
}

export async function unlockKey(input: {
  readonly dir: string;
  readonly provider: AuthOsProvider;
  /**
   * Dossier de la base : rien n'y est écrit ici (il peut contenir une autre base et son sel). Son sel ne sert que si
   * ce Mac n'en a pas ; la copie dans un sens ou l'autre attend la preuve (`afterDatabaseOpened`).
   */
  readonly dataRoot?: string | null;
}): Promise<DbKeyResult> {
  const blob = await readFile(join(input.dir, MASTER_KEY_FILE));
  const masterKey = await input.provider.decrypt(blob);
  // Restauration pas encore prouvée : son sel ; sinon celui de ce Mac ; sinon celui du dossier de données.
  const salt =
    (await readSaltIfValid(join(input.dir, RESTORE_SALT_FILE))) ??
    (await readSaltIfValid(join(input.dir, SALT_FILE))) ??
    (input.dataRoot ? await readSaltIfValid(join(input.dataRoot, SALT_FILE)) : null);
  if (salt === null) throw new SaltMissingError();
  return { dbKeyHex: deriveDbKeyHex(masterKey, salt), salt };
}

export async function restoreFromMnemonic(input: {
  readonly dir: string;
  readonly provider: AuthOsProvider;
  readonly mnemonic: string;
  /** Dossier de la base : son `praxia.salt` fait foi. */
  readonly dataRoot?: string | null;
}): Promise<DbKeyResult> {
  if (!isValidMnemonic(input.mnemonic)) {
    throw new Error("[praxia-desktop] phrase de récupération BIP39 invalide");
  }
  const masterKey = mnemonicToMasterKey(input.mnemonic);
  // Sel de la base d'abord (Mac neuf), sinon celui de ce Mac ; jamais un sel neuf (SaltMissingError).
  const salt = await readRestoreSalt(input.dir, input.dataRoot ?? null);
  await mkdir(input.dir, { recursive: true });
  // Le sel de ce Mac reste intact jusqu'à la preuve (markRestoreVerified) ; rien n'est écrit à côté de la base.
  await writeFileAtomic(join(input.dir, RESTORE_SALT_FILE), salt);
  await writeFile(join(input.dir, RESTORE_UNVERIFIED_FILE), `${new Date().toISOString()}\n`, { mode: PRIVATE_MODE });
  await persistMasterKey(input.dir, input.provider, masterKey);
  // L'avocat vient de saisir sa phrase : elle est connue, rien à lui réafficher.
  await confirmRecoveryPhrase(input.dir);
  return { dbKeyHex: deriveDbKeyHex(masterKey, salt), salt };
}

/** Clé restaurée depuis une phrase, pas encore prouvée sur la base (cf. RESTORE_UNVERIFIED_FILE). */
export async function isRestoreUnverified(dir: string): Promise<boolean> {
  return fileExists(join(dir, RESTORE_UNVERIFIED_FILE));
}

/**
 * La base ne s'est pas ouverte avec la clé restaurée : la clé est retirée (l'écran de restauration revient). Sans
 * marqueur de restauration, rien n'est touché : une clé prouvée n'est jamais effacée ici.
 */
export async function forgetUnverifiedRestore(dir: string): Promise<void> {
  if (!(await isRestoreUnverified(dir))) return;
  await rm(join(dir, MASTER_KEY_FILE), { force: true });
  await rm(join(dir, RESTORE_SALT_FILE), { force: true });
}

/** Le serveur a ouvert la base avec la clé restaurée : la restauration est acquise. */
export async function markRestoreVerified(dir: string): Promise<void> {
  const restoreSaltPath = join(dir, RESTORE_SALT_FILE);
  const restoreSalt = await readSaltIfValid(restoreSaltPath);
  if (restoreSalt !== null) await writeFileAtomic(join(dir, SALT_FILE), restoreSalt);
  // Invalide (≠ 16 octets) : supprimé aussi, sinon il bloquerait toute copie future du sel (afterDatabaseOpened).
  await rm(restoreSaltPath, { force: true });
  await rm(join(dir, RESTORE_UNVERIFIED_FILE), { force: true });
}

/**
 * État de la phrase de récupération de ce poste :
 * - `pending` : générée, pas encore confirmée (lisible par `readPendingRecoveryPhrase`) ;
 * - `confirmed` : l'avocat a confirmé l'avoir notée ;
 * - `unavailable` : coffre existant sans phrase en attente ni confirmation (profil créé avant ce mécanisme :
 *   la phrase a déjà été présentée une fois et n'est plus conservée) ;
 * - `unavailable-acknowledged` : même cas, l'avocat en a pris acte (rien n'a été confirmé) ;
 * - `absent` : aucun coffre sur ce poste.
 */
export type RecoveryPhraseStatus = "pending" | "confirmed" | "unavailable" | "unavailable-acknowledged" | "absent";

export async function recoveryPhraseStatus(dir: string): Promise<RecoveryPhraseStatus> {
  if (await fileExists(join(dir, PENDING_RECOVERY_FILE))) return "pending";
  if (await fileExists(join(dir, RECOVERY_CONFIRMED_FILE))) return "confirmed";
  if (!(await hasExistingKey(dir))) return "absent";
  return (await fileExists(join(dir, RECOVERY_UNAVAILABLE_ACK_FILE))) ? "unavailable-acknowledged" : "unavailable";
}

/** Profil ancien : prise d'acte que la phrase n'est plus affichable. Refusée tant qu'une phrase attend. */
export async function acknowledgeUnavailableRecoveryPhrase(dir: string): Promise<void> {
  const status = await recoveryPhraseStatus(dir);
  if (status === "unavailable-acknowledged") return;
  if (status !== "unavailable") {
    throw new Error(`[praxia-desktop] prise d'acte « phrase indisponible » refusée (état : ${status})`);
  }
  await writeFile(join(dir, RECOVERY_UNAVAILABLE_ACK_FILE), `${new Date().toISOString()}\n`, { mode: PRIVATE_MODE });
}

/** Phrase en attente de confirmation (lecture répétable), ou null. SÉCURITÉ : ne jamais journaliser le résultat. */
export async function readPendingRecoveryPhrase(input: {
  readonly dir: string;
  readonly provider: AuthOsProvider;
}): Promise<string | null> {
  const path = join(input.dir, PENDING_RECOVERY_FILE);
  if (!(await fileExists(path))) return null;
  return (await input.provider.decrypt(await readFile(path))).toString("utf8");
}

/** Seul appel qui efface la phrase : l'avocat a confirmé l'avoir notée. */
export async function confirmRecoveryPhrase(dir: string): Promise<void> {
  await writeFile(join(dir, RECOVERY_CONFIRMED_FILE), `${new Date().toISOString()}\n`, { mode: PRIVATE_MODE });
  await rm(join(dir, PENDING_RECOVERY_FILE), { force: true });
}

/**
 * Décide de la clé au démarrage : setup au 1er lancement (pas de Touch ID,
 * rien à protéger encore) ; sinon Touch ID puis déchiffrement. Pure, testable
 * hors Electron — le caller fournit `promptTouchId` (qui lève si refusé).
 * Base présente (`databaseExists`) sans clé : `RestoreRequiredError`, jamais de clé neuve.
 */
export async function resolveBootKey(input: {
  readonly dir: string;
  readonly provider: AuthOsProvider;
  readonly promptTouchId: () => Promise<void>;
  /** Une base `praxia.db` existe déjà dans le dossier de données. */
  readonly databaseExists: boolean;
  /** Dossier de la base : le sel y est copié (restauration sur un Mac neuf). */
  readonly dataRoot?: string | null;
}): Promise<BootKeyResult> {
  if (await hasExistingKey(input.dir)) {
    await input.promptTouchId();
    return unlockKey({ dir: input.dir, provider: input.provider, dataRoot: input.dataRoot ?? null });
  }
  if (input.databaseExists) throw new RestoreRequiredError();
  if (input.dataRoot) await assertDataRootWritable(input.dataRoot);
  return setupNewKey({ dir: input.dir, provider: input.provider, dataRoot: input.dataRoot ?? null });
}

/** Dossier existant (jamais recréé : un disque débranché ne doit pas devenir un dossier vide) et inscriptible. */
async function assertDataRootWritable(dataRoot: string): Promise<void> {
  try {
    if (!(await stat(dataRoot)).isDirectory()) throw new DataRootUnavailableError();
    await access(dataRoot, fsConstants.W_OK);
  } catch (err) {
    if (err instanceof DataRootUnavailableError) throw err;
    logDataRootFailure("dossier de données inutilisable", err);
    throw new DataRootUnavailableError(err);
  }
}

/**
 * Journal du refus : le code d'origine (ENOSPC, EACCES, ENOENT…) distingue un disque plein d'un dossier absent.
 * Le code seul : `err.message` contient le chemin complet (nom de session macOS, dossier client).
 */
function logDataRootFailure(what: string, err: unknown): void {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  console.warn(`[auth] ${what} : ${typeof code === "string" ? code : "code inconnu"}`);
}

function deriveDbKeyHex(masterKey: Buffer, salt: Buffer): string {
  return formatKeyForPragma(deriveKey(masterKey.toString("hex"), salt));
}

async function persistMasterKey(
  dir: string,
  provider: AuthOsProvider,
  masterKey: Buffer,
): Promise<void> {
  const blob = await provider.encrypt(masterKey);
  await writeFile(join(dir, MASTER_KEY_FILE), blob, { mode: PRIVATE_MODE });
}

async function readRestoreSalt(dir: string, dataRoot: string | null): Promise<Buffer> {
  for (const path of [dataRoot ? join(dataRoot, SALT_FILE) : null, join(dir, SALT_FILE)]) {
    if (path === null) continue;
    const salt = await readSaltIfValid(path);
    if (salt !== null) return salt;
  }
  throw new SaltMissingError();
}

/** Sel lu s'il existe et fait exactement 16 octets ; absent ou tronqué → null (jamais utilisé). */
async function readSaltIfValid(path: string): Promise<Buffer | null> {
  if (!(await fileExists(path))) return null;
  const salt = await readFile(path);
  return salt.length === SALT_BYTES ? salt : null;
}

/**
 * La base s'est ouverte avec la clé dérivée de `usedSalt` (preuve). Dans l'ordre : la restauration est marquée
 * prouvée ; si ce marquage échoue, ou si un sel de restauration est encore là, rien n'est copié. Sinon le sel
 * utilisé est recopié sur ce Mac s'il y manque, puis à côté de la base s'il y manque ou diffère — seulement si le
 * dossier de données n'a pas changé depuis la dérivation. Jamais de sel tronqué.
 */
export async function afterDatabaseOpened(
  input: {
    readonly dir: string;
    readonly dataRoot: string | null;
    readonly usedSalt: Buffer | null;
    readonly stillSameDataRoot: () => boolean;
    readonly log: (line: string) => void;
  },
  deps: { readonly markRestoreVerified: (dir: string) => Promise<void> } = { markRestoreVerified },
): Promise<void> {
  try {
    await deps.markRestoreVerified(input.dir);
  } catch (err) {
    input.log(`[auth] restauration non marquée prouvée, sel non recopié : ${err instanceof Error ? err.message : String(err)}\n`);
    return;
  }
  if (await fileExists(join(input.dir, RESTORE_SALT_FILE))) return;
  const salt = input.usedSalt;
  if (salt === null || salt.length !== SALT_BYTES) return;
  try {
    if (!(await fileExists(join(input.dir, SALT_FILE)))) await writeFileAtomic(join(input.dir, SALT_FILE), salt);
    if (!input.dataRoot || !input.stillSameDataRoot()) return;
    const path = join(input.dataRoot, SALT_FILE);
    if ((await fileExists(path)) && (await readFile(path)).equals(salt)) return;
    await writeFileAtomic(path, salt);
  } catch (err) {
    input.log(`[auth] copie du sel impossible : ${err instanceof Error ? err.message : String(err)}\n`);
  }
}

async function writeSaltToDataRoot(dataRoot: string | null | undefined, salt: Buffer): Promise<void> {
  if (!dataRoot) return;
  // Jamais de mkdir : un disque débranché ne doit pas devenir un dossier vide sur le disque du Mac.
  await writeFileAtomic(join(dataRoot, SALT_FILE), salt);
}

/** Écriture atomique : fichier temporaire voisin, fsync, puis renommage (jamais de sel à moitié écrit). */
async function writeFileAtomic(path: string, data: Buffer): Promise<void> {
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  const handle = await open(tmp, "w", PRIVATE_MODE);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
