// Copie FIGÉE du moteur de base de la version distribuée 0.1.8 (tag git `praxia-app-v0.1.8`).
// Provenance : `git show praxia-app-v0.1.8:packages/server/src/persistence/schema.ts` (SCHEMA_SQL, schéma 14)
// puis `git show praxia-app-v0.1.8:packages/server/src/persistence/db.ts` (openPraxiaDb + migrate + gardes ensure*).
// Seuls les symboles sont suffixés _018 (pour cohabiter avec le code courant). NE PAS MODIFIER : sert à
// construire une base exactement telle que la 0.1.8 la produit, et à vérifier qu'une base migrée par
// la version courante reste exploitable par la 0.1.8 (retour arrière).
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { openEncryptedDb } from "@praxia/storage";

// ───────── schema.ts @ praxia-app-v0.1.8 ─────────
// DDL runtime — fait foi (Prisma reste doc-only, cf. TECH-SPEC ADR-001).
// v2 : table `member` (Équipe). v3 : table `message` (Messagerie).
// v4 : table `agent_def` (Agents / Équipe IA).
// v5 : tables `case_task` + `case_deadline` (Tâches / Calendrier procédural).
// v6 : agent_def gagne graph (JSON) + status.
// v7 : table `profile` (identité avocat) + agent_def gagne updated_at + published_version.
// v8 : tables mail (account/folder/thread/message/attachment).
// v9 : tables agent_run + agent_run_step (historique d'exécution agents).
// v10 : table `web_search_settings` (moteur recherche web + clé Perplexity, 1 ligne/cabinet).
// v11 : tables `agent_thread` + `agent_thread_message` (historique conversations agent, scopé cabinet/dossier, épinglable).
// v12 : mail_attachment gagne `remote_id` (id PJ chez le provider) + `content` (BLOB chiffré par SQLCipher).
// v13 : table `notification` (cloche : echeance/agent_result/sync_error/system/security_alert).
// v14 : tables `agent_thread_summary` + `agent_thread_message_vector` (compaction contexte conversation).
export const SCHEMA_VERSION_018 = 14;

// Identifiant du cabinet unique de l'app desktop (mono-tenant). Doit rester
// aligné avec l'identité du pont desktop (cf. auth/desktop-token.ts). La ligne
// `cabinet` correspondante est semée à l'ouverture de la base (cf. db.ts) afin
// que les écritures cabinet-scoped (dossiers, clients, membres…) satisfassent
// la contrainte FOREIGN KEY dès la première installation.
export const DEFAULT_CABINET_ID_018 = "cab-1";
export const DEFAULT_CABINET_NAME_018 = "Mon cabinet";

export const SCHEMA_SQL_018 = `
CREATE TABLE IF NOT EXISTS cabinet (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  jurisdiction_id TEXT,
  license_key TEXT,
  activated INTEGER,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS client (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  name TEXT NOT NULL,
  contact TEXT,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);
CREATE INDEX IF NOT EXISTS idx_client_cabinet ON client(cabinet_id);

CREATE TABLE IF NOT EXISTS case_file (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  client_id TEXT,
  reference TEXT NOT NULL,
  client_name TEXT NOT NULL,
  matter TEXT NOT NULL,
  sensitivity TEXT NOT NULL,
  jurisdiction_id TEXT,
  created_by_id INTEGER NOT NULL,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id),
  FOREIGN KEY (client_id) REFERENCES client(id)
);
CREATE INDEX IF NOT EXISTS idx_case_cabinet ON case_file(cabinet_id);

CREATE TABLE IF NOT EXISTS member (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  seat_status TEXT NOT NULL,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);
CREATE INDEX IF NOT EXISTS idx_member_cabinet ON member(cabinet_id);

CREATE TABLE IF NOT EXISTS message (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  case_id TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);
CREATE INDEX IF NOT EXISTS idx_message_cabinet ON message(cabinet_id);

CREATE TABLE IF NOT EXISTS agent_def (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  system_prompt TEXT NOT NULL,
  model TEXT NOT NULL,
  graph TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[]}',
  status TEXT NOT NULL DEFAULT 'draft',
  updated_at TEXT,
  published_version INTEGER NOT NULL DEFAULT 0,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);
CREATE INDEX IF NOT EXISTS idx_agent_cabinet ON agent_def(cabinet_id);

CREATE TABLE IF NOT EXISTS case_task (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  title TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);
CREATE INDEX IF NOT EXISTS idx_case_task_case ON case_task(cabinet_id, case_id);

CREATE TABLE IF NOT EXISTS case_deadline (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  label TEXT NOT NULL,
  due_date TEXT NOT NULL,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);
CREATE INDEX IF NOT EXISTS idx_case_deadline_case ON case_deadline(cabinet_id, case_id);

CREATE TABLE IF NOT EXISTS profile (
  cabinet_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '',
  barreau TEXT NOT NULL DEFAULT '',
  toque TEXT NOT NULL DEFAULT '',
  specialties TEXT NOT NULL DEFAULT '[]',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);

CREATE TABLE IF NOT EXISTS mail_account (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT,
  auth_blob TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'connected',
  sync_cursor TEXT,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);
CREATE INDEX IF NOT EXISTS idx_mail_account_cabinet ON mail_account(cabinet_id);

CREATE TABLE IF NOT EXISTS mail_folder (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  remote_id TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'custom',
  unread_count INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (account_id) REFERENCES mail_account(id)
);
CREATE INDEX IF NOT EXISTS idx_mail_folder_account ON mail_folder(account_id);

CREATE TABLE IF NOT EXISTS mail_thread (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  folder_id TEXT NOT NULL,
  remote_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  snippet TEXT,
  last_message_at TEXT NOT NULL,
  unread INTEGER NOT NULL DEFAULT 0,
  has_attachments INTEGER NOT NULL DEFAULT 0,
  case_id TEXT,
  FOREIGN KEY (account_id) REFERENCES mail_account(id),
  FOREIGN KEY (folder_id) REFERENCES mail_folder(id),
  FOREIGN KEY (case_id) REFERENCES case_file(id)
);
CREATE INDEX IF NOT EXISTS idx_mail_thread_folder ON mail_thread(folder_id, last_message_at);

CREATE TABLE IF NOT EXISTS mail_message (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  remote_id TEXT NOT NULL,
  from_name TEXT,
  from_addr TEXT NOT NULL,
  to_addrs TEXT NOT NULL,
  cc_addrs TEXT,
  date TEXT NOT NULL,
  body_html TEXT,
  body_text TEXT,
  seen INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (thread_id) REFERENCES mail_thread(id),
  FOREIGN KEY (account_id) REFERENCES mail_account(id)
);
CREATE INDEX IF NOT EXISTS idx_mail_message_thread ON mail_message(thread_id, date);

CREATE TABLE IF NOT EXISTS mail_attachment (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  blob_path TEXT,
  remote_id TEXT,
  content BLOB,
  FOREIGN KEY (message_id) REFERENCES mail_message(id)
);
CREATE INDEX IF NOT EXISTS idx_mail_attachment_message ON mail_attachment(message_id);

CREATE TABLE IF NOT EXISTS agent_run (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  error TEXT,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);
CREATE INDEX IF NOT EXISTS idx_agent_run_agent ON agent_run(cabinet_id, agent_id);

CREATE TABLE IF NOT EXISTS agent_run_step (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  node_label TEXT NOT NULL,
  status TEXT NOT NULL,
  output TEXT,
  error TEXT,
  ordinal INTEGER NOT NULL,
  FOREIGN KEY (run_id) REFERENCES agent_run(id)
);
CREATE INDEX IF NOT EXISTS idx_agent_run_step_run ON agent_run_step(run_id, ordinal);

CREATE TABLE IF NOT EXISTS web_search_settings (
  cabinet_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'duckduckgo',
  perplexity_key_blob TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_thread (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  case_id TEXT,
  title TEXT NOT NULL DEFAULT 'Nouvelle conversation',
  status TEXT NOT NULL DEFAULT 'regular',
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_thread_scope ON agent_thread(cabinet_id, case_id);

CREATE TABLE IF NOT EXISTS agent_thread_message (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  parent_id TEXT,
  format TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  feedback TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_thread_message_thread ON agent_thread_message(thread_id, created_at);

CREATE TABLE IF NOT EXISTS notification (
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
);
CREATE INDEX IF NOT EXISTS idx_notification_cabinet ON notification(cabinet_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_dedup ON notification(cabinet_id, dedup_key);

CREATE TABLE IF NOT EXISTS agent_thread_summary (
  thread_id TEXT PRIMARY KEY,
  summary TEXT NOT NULL,
  covers_up_to TEXT NOT NULL,
  summary_tokens INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_thread_message_vector (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  embedding BLOB NOT NULL,
  dim INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_atmv_thread ON agent_thread_message_vector(thread_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_atmv_unique ON agent_thread_message_vector(thread_id, message_id);
`;

// ───────── db.ts @ praxia-app-v0.1.8 ─────────

export interface OpenPraxiaDbOptions018 {
  path: string;
  key: Buffer | Uint8Array;
  readonly?: boolean;
}

export function openPraxiaDb018(options: OpenPraxiaDbOptions018): DatabaseType {
  const db = openEncryptedDb({ path: options.path, key: options.key, readonly: options.readonly ?? false });
  db.pragma("foreign_keys = ON");
  migrate(db);
  return db;
}

// Sème le cabinet mono-tenant de l'app desktop si absent. Sans cette ligne, la
// toute première écriture cabinet-scoped (POST /v1/cases, /v1/clients, …) échoue
// avec « FOREIGN KEY constraint failed » sur une base fraîche, car l'identité du
// pont desktop (cf. auth/desktop-token.ts) référence un cabinet jamais créé.
// Idempotent (INSERT OR IGNORE). Appelé par les résolveurs de stores en
// production ; openPraxiaDb reste générique (les tests ouvrent leur propre
// cabinet sans collision).
export function ensureDesktopCabinet018(db: DatabaseType): void {
  db.prepare(
    "INSERT OR IGNORE INTO cabinet (id, name, jurisdiction_id, is_seed, created_at) VALUES (?,?,?,?,?)",
  ).run(DEFAULT_CABINET_ID_018, DEFAULT_CABINET_NAME_018, null, 1, new Date().toISOString());
}

function migrate(db: DatabaseType): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  if (current < SCHEMA_VERSION_018) {
    db.exec(SCHEMA_SQL_018);
    db.pragma(`user_version = ${SCHEMA_VERSION_018}`);
  }
  // Guards additifs idempotents — exécutés à CHAQUE ouverture (pas seulement au bump),
  // pour rattraper une base dont le user_version a été incrémenté sans la migration
  // additive (sinon « no such table / column » persistant). CREATE/ADD … IF NOT EXISTS.
  ensureAgentDefColumns(db); // colonnes additives pour les bases pré-v6 (y compris déjà à v5)
  ensureWebSearchSettingsTable(db); // table additive pour les bases pré-v10
  ensureAgentThreadTables(db); // tables additives pour les bases pré-v11 (historique conversations agent)
  ensureMailAttachmentColumns(db); // colonnes additives pour les bases pré-v12 (remote_id + content BLOB)
  ensureNotificationTable(db); // table additive pour les bases pré-v13 (cloche notifications)
  ensureCompactionTables(db);  // tables additives pour les bases pré-v14 (compaction contexte conversation)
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
}

function ensureAgentDefColumns(db: DatabaseType): void {
  const existing = (db.pragma("table_info(agent_def)") as Array<{ name: string }>).map((c) => c.name);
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
