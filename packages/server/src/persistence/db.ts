import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { PraxiaEncryptionError, openEncryptedDb } from "@praxia/storage";
import {
  MIGRATION_BACKUPS_TO_KEEP,
  MIGRATION_STATUS_MESSAGE,
  PraxiaMigrationError,
  type MigrationEvent,
  createVerifiedBackup,
  pruneMigrationBackups,
  removeStaleRestoreCopies,
  restoreDbBackup,
  reusableBackup,
} from "./migration-backup.js";
import { DEFAULT_CABINET_ID, DEFAULT_CABINET_NAME, SCHEMA_SQL, SCHEMA_VERSION } from "./schema.js";

export { MIGRATION_BACKUPS_TO_KEEP, PraxiaMigrationError, restoreDbBackup };

export interface OpenPraxiaDbOptions {
  path: string;
  key: Buffer | Uint8Array;
  readonly?: boolean;
  /** Octets libres sur le volume de la base (défaut : le système). Injectable pour les tests. */
  freeBytes?: (dir: string) => number;
  /** Reçoit les étapes d'une migration (défaut : message au processus principal si le canal IPC existe). */
  onMigrationEvent?: (event: MigrationEvent) => void;
  /**
   * Accord exigé avant toute migration (build d'essai lancé sur la vraie base) : `"required"` refuse et demande
   * l'accord ; `"<de>:<vers>"` l'accorde pour exactement ce passage de version. Défaut : `PRAXIA_MIGRATION_CONSENT`
   * (posée par l'app en build d'essai seulement) ; absent ⇒ aucune exigence.
   */
  migrationConsent?: string;
  /** Point d'injection de test : appelé après la sauvegarde vérifiée, avant la migration. */
  afterBackup?: (db: DatabaseType) => void;
}

/**
 * Prévient le processus principal de l'app (canal IPC du processus fils) qu'une migration est en cours, finie ou
 * a échoué : il ne doit pas arrêter le serveur pendant une sauvegarde de grosse base, et il affiche le message
 * pour l'avocat. Uniquement quand l'app a ouvert ce canal (`PRAXIA_SECRETS_SOURCE=ipc`) ; jamais de levée.
 */
/**
 * Jeton du protocole d'accord : présent dans le bundle serveur seulement si ce code (refus sans accord) y est.
 * L'app le cherche avant de lancer le serveur en build d'essai sur la vraie base. Ne pas renommer sans l'app.
 */
const MIGRATION_CONSENT_PROTOCOL = "PRAXIA_MIGRATION_CONSENT_PROTOCOL_v1";

function defaultMigrationNotifier(event: MigrationEvent): void {
  if (process.env.PRAXIA_SECRETS_SOURCE !== "ipc" || typeof process.send !== "function") return;
  try {
    process.send({ type: MIGRATION_STATUS_MESSAGE, ...event });
  } catch {
    // Canal fermé : rien à signaler.
  }
}

/** Marqueur posé quand une migration a échoué sans base intacte ni restaurée : plus aucune copie n'est effacée. */
function unrecoveredMarker(path: string): string {
  return `${path}.migration-unrecovered`;
}

/** Copies (`.failed-*`, `.restore-*`, `.backup-v*`) à côté d'une base : signe qu'elle existait. */
function dbSiblings(path: string): string[] {
  const base = basename(path);
  let names: string[];
  try {
    names = readdirSync(dirname(path));
  } catch {
    return [];
  }
  return names.filter((n) => [".failed-", ".restore-", ".backup-v"].some((s) => n.startsWith(`${base}${s}`))).sort();
}

export function openPraxiaDb(options: OpenPraxiaDbOptions): DatabaseType {
  const existedBefore = existsSync(options.path);
  if (!options.readonly && !existedBefore) {
    // Base absente mais copies à côté : une restauration a été interrompue ou la base a disparu. Créer une base
    // vide ferait croire à l'avocat que ses données sont perdues (et les copies seraient ensuite effacées).
    const siblings = dbSiblings(options.path);
    if (siblings.length > 0) {
      const failure = new PraxiaMigrationError({
        code: "db_missing",
        fromVersion: 0,
        backupPath: null,
        restored: false,
        siblings,
        cause: new Error(`base absente, copies présentes : ${siblings.join(", ")}`),
      });
      (options.onMigrationEvent ?? defaultMigrationNotifier)({ state: "failed", code: failure.code, userMessage: failure.userMessage });
      throw failure;
    }
  }
  // Copie de restauration laissée par un arrêt en pleine restauration : jamais une base, à effacer.
  if (!options.readonly) removeStaleRestoreCopies(options.path);
  let db: DatabaseType;
  try {
    db = openEncryptedDb({ path: options.path, key: options.key, readonly: options.readonly ?? false });
  } catch (err) {
    // Base existante qui refuse la clé : le processus principal doit le savoir (clé restaurée d'un autre coffre),
    // distinct d'une panne de démarrage. Aucune donnée n'a été touchée.
    if (existedBefore && err instanceof PraxiaEncryptionError) {
      (options.onMigrationEvent ?? defaultMigrationNotifier)({ state: "open-failed", code: "wrong_key" });
    }
    throw err;
  }
  db.pragma("foreign_keys = ON");
  if (options.readonly) {
    migrate(db);
    return db;
  }
  const fromVersion = db.pragma("user_version", { simple: true }) as number;
  // Base neuve (fichier absent, ou présent sans aucune table) ou déjà à jour : rien à protéger.
  if (!existedBefore || fromVersion >= SCHEMA_VERSION || !hasUserTables(db)) {
    db.transaction(() => migrate(db))();
    return db;
  }
  // Lancé par l'app (canal IPC) sans aucune valeur d'accord : processus principal d'avant la demande d'accord
  // (`dist-electron/main.js` non reconstruit). Le main d'après la pose toujours (vide hors build d'essai) : on
  // ne peut pas savoir si c'est la vraie base, donc accord exigé. Sans canal IPC (navigateur, conteneur) : rien.
  const consent =
    options.migrationConsent ??
    process.env.PRAXIA_MIGRATION_CONSENT ??
    (process.env.PRAXIA_SECRETS_SOURCE === "ipc" ? "required" : undefined);
  if (consent !== undefined && consent !== "" && consent !== `${String(fromVersion)}:${String(SCHEMA_VERSION)}`) {
    // Rien n'a encore été écrit : ni copie, ni migration. L'app demande l'accord puis relance le serveur.
    closeQuietly(db);
    const failure = new PraxiaMigrationError({
      code: "consent_required",
      fromVersion,
      backupPath: null,
      restored: false,
      // Jeton du protocole utilisé ICI : présent dans le bundle si et seulement si ce refus y est (l'app le cherche).
      cause: new Error(`${MIGRATION_CONSENT_PROTOCOL} : accord requis pour migrer v${String(fromVersion)} → v${String(SCHEMA_VERSION)}`),
    });
    (options.onMigrationEvent ?? defaultMigrationNotifier)({ state: "consent-required", fromVersion, toVersion: SCHEMA_VERSION });
    throw failure;
  }
  return migrateWithBackup(db, options, fromVersion);
}

/**
 * Migration d'une base existante : sauvegarde chiffrée vérifiée AVANT toute modification, migration dans
 * une transaction, restauration automatique depuis la sauvegarde si elle échoue.
 */
function migrateWithBackup(db: DatabaseType, options: OpenPraxiaDbOptions, fromVersion: number): DatabaseType {
  const notify = options.onMigrationEvent ?? defaultMigrationNotifier;
  notify({ state: "started", fromVersion });
  const schemaBefore = schemaFingerprint(db);
  let backupPath: string;
  try {
    // Essai précédent à la même version et base non modifiée depuis : sa copie vérifiée suffit (une grosse base
    // ne se recopie pas à chaque relance). La migration elle-même reste transactionnelle : disque plein ⇒ annulée.
    backupPath =
      reusableBackup(options.path, fromVersion, options.key) ??
      createVerifiedBackup(db, options.path, options.key, fromVersion, {
        ...(options.freeBytes ? { freeBytes: options.freeBytes } : {}),
      });
  } catch (err) {
    closeQuietly(db);
    const failure = new PraxiaMigrationError({ code: "backup_failed", fromVersion, backupPath: null, restored: false, cause: err });
    notify({ state: "failed", code: failure.code, userMessage: failure.userMessage });
    throw failure;
  }
  // Rotation dès que la copie est vérifiée (et non après la migration) : une migration qui échoue à chaque
  // lancement ne doit pas empiler une copie complète par essai. La copie qu'on vient de faire est la plus
  // récente : elle n'est jamais effacée.
  // Pas de rotation après un échec non rattrapé (base ni intacte ni restaurée) : chaque copie peut compter.
  if (!existsSync(unrecoveredMarker(options.path))) {
    pruneMigrationBackups(options.path, MIGRATION_BACKUPS_TO_KEEP, backupPath);
  }
  try {
    options.afterBackup?.(db);
    db.transaction(() => migrate(db))();
  } catch (err) {
    closeQuietly(db);
    // Migration transactionnelle : en général la base est revenue d'elle-même à son état d'avant. On le vérifie
    // en la rouvrant ; intacte, on n'y touche pas. Sinon seulement, restauration depuis la copie (la base abîmée
    // est conservée sur place en .failed-<horodatage>).
    const intact = isIntact(options.path, options.key, fromVersion, schemaBefore);
    let restored = false;
    if (!intact) {
      try {
        restoreDbBackup(options.path, backupPath);
        restored = true;
      } catch {
        // La sauvegarde reste en place à côté du fichier : le message destiné à l'avocat l'indique.
      }
    }
    if (!intact && !restored) {
      try {
        writeFileSync(unrecoveredMarker(options.path), `${new Date().toISOString()} ${basename(backupPath)}\n`, { mode: 0o600 });
      } catch {
        // Marqueur impossible : la rotation suivante pourra effacer des copies anciennes, la plus récente reste.
      }
    }
    const failure = new PraxiaMigrationError({ code: "migration_failed", fromVersion, backupPath, restored, intact, cause: err });
    notify({ state: "failed", code: failure.code, userMessage: failure.userMessage });
    throw failure;
  }
  // Migration réussie et vérifiée (version attendue ET base saine) : l'échec non rattrapé d'avant est dépassé, la
  // rotation reprend (m5). Sans ces deux preuves, le marqueur reste et les anciennes copies avec.
  if (db.pragma("user_version", { simple: true }) === SCHEMA_VERSION && db.pragma("quick_check", { simple: true }) === "ok") {
    rmSync(unrecoveredMarker(options.path), { force: true });
  }
  notify({ state: "done" });
  return db;
}

/** Empreinte du schéma (tables, index, déclencheurs et leur SQL) : un changement hors transaction la modifie. */
function schemaFingerprint(db: DatabaseType): string {
  return JSON.stringify(db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name").all());
}

/** Base rouvrable, à l'ancienne version, au même schéma, et `quick_check` ok. Jamais de levée. */
function isIntact(path: string, key: Buffer | Uint8Array, fromVersion: number, schemaBefore: string): boolean {
  let db: DatabaseType | null = null;
  try {
    db = openEncryptedDb({ path, key, readonly: true });
    return (
      db.pragma("user_version", { simple: true }) === fromVersion &&
      db.pragma("quick_check", { simple: true }) === "ok" &&
      schemaFingerprint(db) === schemaBefore
    );
  } catch {
    return false;
  } finally {
    if (db !== null) closeQuietly(db);
  }
}

function hasUserTables(db: DatabaseType): boolean {
  const row = db
    .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .get() as { n: number };
  return row.n > 0;
}

function closeQuietly(db: DatabaseType): void {
  try {
    db.close();
  } catch {
    // déjà fermée
  }
}

// Sème le cabinet mono-tenant de l'app desktop si absent. Sans cette ligne, la
// toute première écriture cabinet-scoped (POST /v1/cases, /v1/clients, …) échoue
// avec « FOREIGN KEY constraint failed » sur une base fraîche, car l'identité du
// pont desktop (cf. auth/desktop-token.ts) référence un cabinet jamais créé.
// Idempotent (INSERT OR IGNORE). Appelé par les résolveurs de stores en
// production ; openPraxiaDb reste générique (les tests ouvrent leur propre
// cabinet sans collision).
export function ensureDesktopCabinet(db: DatabaseType): void {
  db.prepare(
    "INSERT OR IGNORE INTO cabinet (id, name, jurisdiction_id, is_seed, created_at) VALUES (?,?,?,?,?)",
  ).run(DEFAULT_CABINET_ID, DEFAULT_CABINET_NAME, null, 1, new Date().toISOString());
}

function migrate(db: DatabaseType): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  if (current < SCHEMA_VERSION) {
    // Base existante plus ancienne : ajouter d'abord les colonnes manquantes, sinon les CREATE INDEX de
    // SCHEMA_SQL visant une colonne récente (ex. mail_thread.client_id) échouent sur « no such column ».
    if (hasUserTables(db)) applyAdditiveGuards(db);
    db.exec(SCHEMA_SQL);
    db.pragma(`user_version = ${SCHEMA_VERSION}`);
  }
  applyAdditiveGuards(db);
  backfillOrphanCaseClients(db); // rattrape les affaires sans client_id (migration v15)
}

// Guards additifs idempotents — exécutés à CHAQUE ouverture (pas seulement au bump),
// pour rattraper une base dont le user_version a été incrémenté sans la migration
// additive (sinon « no such table / column » persistant). CREATE/ADD … IF NOT EXISTS.
function applyAdditiveGuards(db: DatabaseType): void {
  ensureAgentDefColumns(db); // colonnes additives pour les bases pré-v6 (y compris déjà à v5)
  ensureWebSearchSettingsTable(db); // table additive pour les bases pré-v10
  ensureAgentThreadTables(db); // tables additives pour les bases pré-v11 (historique conversations agent)
  ensureMailAttachmentColumns(db); // colonnes additives pour les bases pré-v12 (remote_id + content BLOB)
  ensureNotificationTable(db); // table additive pour les bases pré-v13 (cloche notifications)
  ensureCompactionTables(db);  // tables additives pour les bases pré-v14 (compaction contexte conversation)
  ensureClientProfileColumns(db); // colonnes additives pour les bases pré-v16 (profil client enrichi)
  ensureMailThreadClientId(db); // colonne additive pour les bases pré-v15 (liaison fil → client)
  ensureCaseWorkflowStatus(db); // colonne additive pour les bases pré-v17 (kanban affaires)
  ensureLinkTables(db); // tables additives pour les bases pré-v18 (Praxia Link hôte)
  ensureCaseRepresentation(db); // colonnes additives pour les bases pré-v20 (partie représentée, adverse, juridiction saisie)
  ensureCaseGenerationTable(db); // table additive pour les bases pré-v21 (analyses et conclusions générées)
  ensureAiModelSettingsTable(db); // table additive pré-v22 (modèle IA local / en ligne) + colonne consent_version (v29)
  ensureCaseFileV23(db); // colonnes additives pour les bases pré-v23 (avocat adverse, clôture, conflits)
  ensureCaseDeadlineV24(db); // colonnes additives pour les bases pré-v24 (type, source, fait)
  ensureCaseNoteTable(db); // table additive pour les bases pré-v25 (notes d'entretien)
  ensureDocumentTemplateTable(db); // table additive pour les bases pré-v26 (modèles de documents)
  ensureCaseFeesTables(db); // tables additives pour les bases pré-v27 (temps passé, convention d'honoraires)
  ensureClientKycColumns(db); // colonnes additives pour les bases pré-v28 (identification du client)
}

// Colonnes additives (v12) : id distant provider + contenu caché (BLOB chiffré par SQLCipher).
// Exécuté à chaque ouverture pour rattraper les bases dont user_version a été incrémenté
// avant la migration effective.
function ensureMailAttachmentColumns(db: DatabaseType): void {
  const existing = (db.pragma("table_info(mail_attachment)") as Array<{ name: string }>).map((c) => c.name);
  if (existing.length === 0) return; // table absente (ne devrait pas arriver, mais garde)
  if (!existing.includes("remote_id")) {
    db.exec(`ALTER TABLE mail_attachment ADD COLUMN remote_id TEXT`);
  }
  if (!existing.includes("content")) {
    db.exec(`ALTER TABLE mail_attachment ADD COLUMN content BLOB`);
  }
  if (!existing.includes("content_id")) {
    db.exec(`ALTER TABLE mail_attachment ADD COLUMN content_id TEXT`);
  }
}

function ensureAgentDefColumns(db: DatabaseType): void {
  const existing = (db.pragma("table_info(agent_def)") as Array<{ name: string }>).map((c) => c.name);
  if (existing.length === 0) return; // table absente (base ancienne) : créée ensuite par SCHEMA_SQL
  if (!existing.includes("graph")) {
    db.exec(`ALTER TABLE agent_def ADD COLUMN graph TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[]}'`);
  }
  if (!existing.includes("status")) {
    db.exec(`ALTER TABLE agent_def ADD COLUMN status TEXT NOT NULL DEFAULT 'draft'`);
  }
  if (!existing.includes("updated_at")) {
    db.exec(`ALTER TABLE agent_def ADD COLUMN updated_at TEXT`);
  }
  if (!existing.includes("published_version")) {
    db.exec(`ALTER TABLE agent_def ADD COLUMN published_version INTEGER NOT NULL DEFAULT 0`);
  }
}

// Table additive (v10) pour les bases ouvertes avant l'introduction de
// web_search_settings : idempotent (CREATE TABLE IF NOT EXISTS).
function ensureWebSearchSettingsTable(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS web_search_settings (
    cabinet_id TEXT PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'duckduckgo',
    perplexity_key_blob TEXT,
    updated_at TEXT NOT NULL
  )`);
}

// Tables additives (v11) pour les bases ouvertes avant l'introduction de
// l'historique des conversations de l'agent : idempotent (CREATE TABLE IF NOT EXISTS).
function ensureAgentThreadTables(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS agent_thread (
    id TEXT PRIMARY KEY,
    cabinet_id TEXT NOT NULL,
    case_id TEXT,
    title TEXT NOT NULL DEFAULT 'Nouvelle conversation',
    status TEXT NOT NULL DEFAULT 'regular',
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_agent_thread_scope ON agent_thread(cabinet_id, case_id)`);
  db.exec(`CREATE TABLE IF NOT EXISTS agent_thread_message (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    parent_id TEXT,
    format TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    feedback TEXT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_agent_thread_message_thread ON agent_thread_message(thread_id, created_at)`);
  // Colonne additive (feedback 👍👎 sur les messages de l'agent) pour les bases
  // dont la table existait déjà sans elle : ALTER idempotent via pragma.
  const msgCols = (db.pragma("table_info(agent_thread_message)") as Array<{ name: string }>).map((c) => c.name);
  if (msgCols.length > 0 && !msgCols.includes("feedback")) {
    db.exec(`ALTER TABLE agent_thread_message ADD COLUMN feedback TEXT NULL`);
  }
}

// Table additive (v13) pour les bases ouvertes avant l'introduction des
// notifications : idempotent (CREATE TABLE/INDEX IF NOT EXISTS).
function ensureNotificationTable(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS notification (
    id TEXT PRIMARY KEY,
    cabinet_id TEXT NOT NULL,
    type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    related_entity_type TEXT,
    related_entity_id TEXT,
    action_url TEXT,
    dedup_key TEXT,
    read_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notification_cabinet ON notification(cabinet_id, created_at)`);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_dedup ON notification(cabinet_id, dedup_key)`);
}

// Tables additives (v14) pour les bases ouvertes avant l'introduction de la
// compaction du contexte de conversation : idempotent (CREATE TABLE/INDEX IF NOT EXISTS).
function ensureCompactionTables(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS agent_thread_summary (
    thread_id TEXT PRIMARY KEY,
    summary TEXT NOT NULL,
    covers_up_to TEXT NOT NULL,
    summary_tokens INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS agent_thread_message_vector (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    embedding BLOB NOT NULL,
    dim INTEGER NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_atmv_thread ON agent_thread_message_vector(thread_id)`);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_atmv_unique ON agent_thread_message_vector(thread_id, message_id)`);
}

// Colonnes additives (v28) : fiche d'identification du client (LCB-FT). Pas de CHECK sur
// `kyc_risk` ici (ALTER TABLE ADD COLUMN) : il est dans SCHEMA_SQL pour les bases neuves, et
// l'API valide l'énumération (zod) dans tous les cas.
const CLIENT_KYC_COLUMNS = [
  "kyc_id_type",
  "kyc_id_reference",
  "kyc_verified_at",
  "kyc_verified_by",
  "kyc_beneficial_owner",
  "kyc_risk",
  "kyc_notes",
] as const;

function ensureClientKycColumns(db: DatabaseType): void {
  const existing = (db.pragma("table_info(client)") as Array<{ name: string }>).map((c) => c.name);
  if (existing.length === 0) return;
  for (const col of CLIENT_KYC_COLUMNS) {
    if (!existing.includes(col)) db.exec(`ALTER TABLE client ADD COLUMN ${col} TEXT`);
  }
}

// Colonnes additives (v16) pour les bases ouvertes avant l'enrichissement du profil client.
function ensureClientProfileColumns(db: DatabaseType): void {
  const existing = (db.pragma("table_info(client)") as Array<{ name: string }>).map((c) => c.name);
  if (existing.length === 0) return;
  if (!existing.includes("kind")) {
    db.exec(`ALTER TABLE client ADD COLUMN kind TEXT NOT NULL DEFAULT 'person'`);
  }
  if (!existing.includes("phone")) {
    db.exec(`ALTER TABLE client ADD COLUMN phone TEXT`);
  }
  if (!existing.includes("emails")) {
    db.exec(`ALTER TABLE client ADD COLUMN emails TEXT NOT NULL DEFAULT '[]'`);
  }
  if (!existing.includes("address_line")) {
    db.exec(`ALTER TABLE client ADD COLUMN address_line TEXT`);
  }
  if (!existing.includes("postal_code")) {
    db.exec(`ALTER TABLE client ADD COLUMN postal_code TEXT`);
  }
  if (!existing.includes("city")) {
    db.exec(`ALTER TABLE client ADD COLUMN city TEXT`);
  }
  if (!existing.includes("siret")) {
    db.exec(`ALTER TABLE client ADD COLUMN siret TEXT`);
  }
  if (!existing.includes("notes")) {
    db.exec(`ALTER TABLE client ADD COLUMN notes TEXT`);
  }
  // Backfill emails depuis contact legacy (idempotent).
  db.exec(
    `UPDATE client SET emails = json_array(lower(trim(contact)))
     WHERE (emails IS NULL OR emails = '[]') AND contact IS NOT NULL AND contact LIKE '%@%'`,
  );
}

// Colonne additive (v15) pour lier un fil email à un client.
function ensureMailThreadClientId(db: DatabaseType): void {
  const cols = (db.pragma("table_info(mail_thread)") as Array<{ name: string }>).map((c) => c.name);
  if (cols.length === 0) return;
  if (!cols.includes("client_id")) {
    db.exec(`ALTER TABLE mail_thread ADD COLUMN client_id TEXT REFERENCES client(id)`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_mail_thread_client ON mail_thread(client_id, last_message_at)`);
}

// Colonne additive (v17) pour le kanban des affaires.
function ensureCaseWorkflowStatus(db: DatabaseType): void {
  const cols = (db.pragma("table_info(case_file)") as Array<{ name: string }>).map((c) => c.name);
  if (cols.length === 0) return;
  if (!cols.includes("workflow_status")) {
    db.exec(`ALTER TABLE case_file ADD COLUMN workflow_status TEXT NOT NULL DEFAULT 'intake'`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_case_client ON case_file(client_id)`);
}

// Colonnes additives (v20) : partie représentée, partie adverse, juridiction saisie.
// Idempotent : n'ajoute que les colonnes manquantes (SQLCipher, même chemin que les autres ensure*).
function ensureCaseRepresentation(db: DatabaseType): void {
  const cols = (db.pragma("table_info(case_file)") as Array<{ name: string }>).map((c) => c.name);
  if (cols.length === 0) return;
  for (const name of ["client_role", "opposing_party", "court"]) {
    if (!cols.includes(name)) {
      db.exec(`ALTER TABLE case_file ADD COLUMN ${name} TEXT`);
    }
  }
}

// Colonnes additives (v23) : avocat adverse, clôture/conservation, contrôle de conflits (JSON).
// Idempotent : n'ajoute que les colonnes manquantes.
function ensureCaseFileV23(db: DatabaseType): void {
  const cols = (db.pragma("table_info(case_file)") as Array<{ name: string }>).map((c) => c.name);
  if (cols.length === 0) return;
  for (const name of [
    "opposing_counsel",
    "closed_at",
    "closure_reason",
    "retain_until",
    "conflict_checked_at",
    "conflict_hits",
  ]) {
    if (!cols.includes(name)) {
      db.exec(`ALTER TABLE case_file ADD COLUMN ${name} TEXT`);
    }
  }
}

// Colonnes additives (v24) : type d'échéance, pièce source + extrait, date de clôture.
// Idempotent : n'ajoute que les colonnes manquantes ; les lignes existantes reçoivent kind='echeance'.
function ensureCaseDeadlineV24(db: DatabaseType): void {
  const cols = (db.pragma("table_info(case_deadline)") as Array<{ name: string }>).map((c) => c.name);
  if (cols.length === 0) return;
  if (!cols.includes("kind")) db.exec("ALTER TABLE case_deadline ADD COLUMN kind TEXT NOT NULL DEFAULT 'echeance'");
  for (const name of ["source_document_id", "source_excerpt", "done_at"]) {
    if (!cols.includes(name)) db.exec(`ALTER TABLE case_deadline ADD COLUMN ${name} TEXT`);
  }
}

// Table additive (v25) : notes d'entretien d'une affaire. ON DELETE CASCADE (foreign_keys = ON à
// l'ouverture) : supprimer l'affaire supprime ses notes. Idempotent (CREATE … IF NOT EXISTS).
function ensureCaseNoteTable(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS case_note (
    id TEXT PRIMARY KEY,
    cabinet_id TEXT NOT NULL,
    case_id TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    met_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (cabinet_id) REFERENCES cabinet(id),
    FOREIGN KEY (case_id) REFERENCES case_file(id) ON DELETE CASCADE
  )`);
  db.exec("CREATE INDEX IF NOT EXISTS idx_case_note_case ON case_note(cabinet_id, case_id)");
}

// Table additive (v26) : modèles de courriers et d'actes du cabinet. Les modèles intégrés y sont
// insérés à la première lecture (cf. document-template-store). Idempotent (CREATE … IF NOT EXISTS).
function ensureDocumentTemplateTable(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS document_template (
    id TEXT PRIMARY KEY,
    cabinet_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('courrier','acte','convention')),
    body TEXT NOT NULL DEFAULT '',
    is_builtin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
  )`);
  db.exec("CREATE INDEX IF NOT EXISTS idx_document_template_cabinet ON document_template(cabinet_id)");
}

// Tables additives (v27) : temps passé et convention d'honoraires d'une affaire. ON DELETE CASCADE
// (foreign_keys = ON à l'ouverture) : supprimer l'affaire supprime ses saisies et sa convention.
// Idempotent (CREATE … IF NOT EXISTS).
function ensureCaseFeesTables(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS time_entry (
    id TEXT PRIMARY KEY,
    cabinet_id TEXT NOT NULL,
    case_id TEXT NOT NULL,
    work_date TEXT NOT NULL,
    minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
    description TEXT NOT NULL DEFAULT '',
    billable INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (cabinet_id) REFERENCES cabinet(id),
    FOREIGN KEY (case_id) REFERENCES case_file(id) ON DELETE CASCADE
  )`);
  db.exec("CREATE INDEX IF NOT EXISTS idx_time_entry_case ON time_entry(cabinet_id, case_id)");
  db.exec(`CREATE TABLE IF NOT EXISTS fee_agreement (
    case_id TEXT PRIMARY KEY,
    cabinet_id TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('horaire','forfait','resultat','mixte')),
    hourly_rate_cents INTEGER,
    flat_fee_cents INTEGER,
    success_fee_pct REAL,
    vat_rate_pct REAL,
    signed_at TEXT,
    notes TEXT,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (cabinet_id) REFERENCES cabinet(id),
    FOREIGN KEY (case_id) REFERENCES case_file(id) ON DELETE CASCADE
  )`);
}

// Table additive (v21) : analyses et conclusions générées par affaire (texte + références
// de sources), chiffrées par SQLCipher comme le reste. Idempotent (CREATE … IF NOT EXISTS).
function ensureCaseGenerationTable(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS case_generation (
    cabinet_id TEXT NOT NULL,
    case_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    sources TEXT NOT NULL DEFAULT '[]',
    generated_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (cabinet_id, case_id, kind),
    FOREIGN KEY (cabinet_id) REFERENCES cabinet(id),
    FOREIGN KEY (case_id) REFERENCES case_file(id) ON DELETE CASCADE
  )`);
}

// Table additive (v22) : réglage « Modèle IA » (local / en ligne OpenRouter). La clé du
// cabinet vit ici, chiffrée par SQLCipher comme le reste. Idempotent (CREATE … IF NOT EXISTS).
function ensureAiModelSettingsTable(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_model_settings (
    cabinet_id TEXT PRIMARY KEY,
    mode TEXT NOT NULL DEFAULT 'local',
    provider TEXT NOT NULL DEFAULT 'openrouter',
    model_id TEXT NOT NULL,
    api_key_blob TEXT,
    consent_at TEXT,
    consent_version INTEGER,
    context_limit INTEGER,
    updated_at TEXT NOT NULL
  )`);
  // Colonne additive (v29) : version du texte de consentement. Absente = consentement antérieur.
  const existing = (db.pragma("table_info(ai_model_settings)") as Array<{ name: string }>).map((c) => c.name);
  if (!existing.includes("consent_version")) {
    db.exec(`ALTER TABLE ai_model_settings ADD COLUMN consent_version INTEGER`);
  }
  // Colonne additive, sans changement de version : contexte choisi en ligne. NULL = Auto (installations antérieures).
  if (!existing.includes("context_limit")) {
    // Ces installations ont enregistré d'office l'ancien modèle présélectionné (l'écran l'envoyait toujours) : rien ne le
    // distingue d'un choix. Il passe UNE fois au nouveau défaut ; les autres modèles restent, et Qwen3.8 choisi ensuite aussi.
    db.transaction(() => {
      db.exec(`ALTER TABLE ai_model_settings ADD COLUMN context_limit INTEGER`);
      db.exec(`UPDATE ai_model_settings SET model_id = 'qwen/qwen4-35b-a3b'
        WHERE provider = 'openrouter' AND model_id = 'qwen/qwen3.8-27b'`);
    })();
  }
  ensureOnlineProviderSettingsTable(db);
}

// Table additive (U7) : un réglage par fournisseur en ligne (clé, cases d'accord, modèles vérifiés, options), chiffré
// par SQLCipher comme le reste. Sans changement de version : guard idempotent exécuté à chaque ouverture.
// La clé OpenRouter historique (ai_model_settings.api_key_blob) y est déplacée une fois, puis effacée de l'ancienne
// colonne (aucune copie périmée d'un secret ne reste derrière).
function ensureOnlineProviderSettingsTable(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS online_provider_settings (
    cabinet_id TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    api_key_blob TEXT,
    acks_json TEXT NOT NULL DEFAULT '[]',
    acks_version INTEGER,
    verified_models_json TEXT NOT NULL DEFAULT '[]',
    options_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (cabinet_id, provider_id)
  )`);
  db.transaction(() => {
    // Upsert : une clé encore dans la colonne historique (écrite par une version antérieure) est la plus récente ;
    // elle remplace celle de la ligne openrouter au lieu d'être perdue par l'effacement qui suit.
    db.exec(`INSERT INTO online_provider_settings (cabinet_id, provider_id, api_key_blob, updated_at)
      SELECT cabinet_id, 'openrouter', api_key_blob, updated_at FROM ai_model_settings WHERE api_key_blob IS NOT NULL
      ON CONFLICT(cabinet_id, provider_id) DO UPDATE SET api_key_blob = excluded.api_key_blob, updated_at = excluded.updated_at`);
    db.exec(`UPDATE ai_model_settings SET api_key_blob = NULL WHERE api_key_blob IS NOT NULL`);
  })();
}

// Tables additives (v18) pour Praxia Link (appairage postes clients).
function ensureLinkTables(db: DatabaseType): void {
  db.exec(`CREATE TABLE IF NOT EXISTS link_paired_device (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    device_label TEXT NOT NULL,
    license_sub TEXT NOT NULL,
    license_seat INTEGER,
    license_email_hash TEXT,
    tailscale_login TEXT,
    token_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','active','revoked')),
    paired_at TEXT NOT NULL,
    last_seen_at TEXT,
    revoked_at TEXT
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_link_device_status ON link_paired_device(status)`);
  db.exec(`CREATE TABLE IF NOT EXISTS link_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    device_id TEXT,
    detail TEXT,
    created_at TEXT NOT NULL
  )`);
}

// Migration v15 : rattache chaque affaire orpheline à un client (match par nom ou création).
function backfillOrphanCaseClients(db: DatabaseType): void {
  const orphans = db
    .prepare(`SELECT id, cabinet_id, client_name FROM case_file WHERE client_id IS NULL`)
    .all() as Array<{ id: string; cabinet_id: string; client_name: string }>;
  for (const row of orphans) {
    const name = row.client_name.trim();
    if (!name) continue;
    const match = db
      .prepare(`SELECT id FROM client WHERE cabinet_id = ? AND lower(trim(name)) = lower(trim(?)) LIMIT 1`)
      .get(row.cabinet_id, name) as { id: string } | undefined;
    let clientId = match?.id;
    if (!clientId) {
      clientId = randomUUID();
      const created_at = new Date().toISOString();
      db.prepare(
        `INSERT INTO client (id, cabinet_id, name, kind, contact, phone, emails, is_seed, created_at)
         VALUES (?,?,?,?,?,?,?,0,?)`,
      ).run(clientId, row.cabinet_id, name, "person", null, null, "[]", created_at);
    }
    db.prepare(`UPDATE case_file SET client_id = ? WHERE id = ?`).run(clientId, row.id);
  }
}
