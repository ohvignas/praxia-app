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
// v15 : client.emails + mail_thread.client_id + backfill affaire.client_id.
// v16 : profil client enrichi (kind, phone, adresse, siret, notes).
// v17 : case_file.workflow_status (kanban affaires).
// v18 : tables link_paired_device + link_audit (Praxia Link hôte).
// v19 : mail_attachment gagne `content_id` (cid: inline images pour affichage HTML).
// v20 : case_file gagne `client_role`, `opposing_party`, `court` (partie représentée, partie adverse, juridiction saisie).
// v21 : table `case_generation` (synthèse, forces/faiblesses, enjeux financiers, conclusions générés par affaire).
// v22 : table `ai_model_settings` (mode local / en ligne OpenRouter + clé du cabinet, 1 ligne/cabinet).
// v23 : case_file gagne `opposing_counsel`, `closed_at`, `closure_reason`, `retain_until`, `conflict_checked_at`, `conflict_hits` (avocat adverse, clôture, conflits d'intérêts).
// v24 : case_deadline gagne `kind` (audience/echeance/rdv), `source_document_id`, `source_excerpt`, `done_at` (agenda des échéances).
// v25 : table `case_note` (notes d'entretien rattachées à une affaire, visibles par l'assistant).
// v26 : table `document_template` (modèles de courriers et d'actes du cabinet, intégrés + personnels).
// v27 : tables `time_entry` (temps passé par affaire) et `fee_agreement` (convention d'honoraires : mode, taux).
// v28 : `client` gagne les colonnes kyc_* (fiche d'identification : pièce, vérification, bénéficiaire effectif, niveau de risque, notes).
// v29 : `ai_model_settings` gagne `consent_version` (version du texte de consentement « modèle en ligne »).
export const SCHEMA_VERSION = 29;

// Identifiant du cabinet unique de l'app desktop (mono-tenant). Doit rester
// aligné avec l'identité du pont desktop (cf. auth/desktop-token.ts). La ligne
// `cabinet` correspondante est semée à l'ouverture de la base (cf. db.ts) afin
// que les écritures cabinet-scoped (dossiers, clients, membres…) satisfassent
// la contrainte FOREIGN KEY dès la première installation.
export const DEFAULT_CABINET_ID = "cab-1";
export const DEFAULT_CABINET_NAME = "Mon cabinet";

export const SCHEMA_SQL = `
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
  kind TEXT NOT NULL DEFAULT 'person',
  contact TEXT,
  phone TEXT,
  emails TEXT NOT NULL DEFAULT '[]',
  address_line TEXT,
  postal_code TEXT,
  city TEXT,
  siret TEXT,
  notes TEXT,
  kyc_id_type TEXT,
  kyc_id_reference TEXT,
  kyc_verified_at TEXT,
  kyc_verified_by TEXT,
  kyc_beneficial_owner TEXT,
  kyc_risk TEXT CHECK (kyc_risk IN ('faible','normal','eleve')),
  kyc_notes TEXT,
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
  workflow_status TEXT NOT NULL DEFAULT 'intake',
  client_role TEXT,
  opposing_party TEXT,
  court TEXT,
  opposing_counsel TEXT,
  closed_at TEXT,
  closure_reason TEXT,
  retain_until TEXT,
  conflict_checked_at TEXT,
  conflict_hits TEXT,
  created_by_id INTEGER NOT NULL,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id),
  FOREIGN KEY (client_id) REFERENCES client(id)
);
CREATE INDEX IF NOT EXISTS idx_case_cabinet ON case_file(cabinet_id);
CREATE INDEX IF NOT EXISTS idx_case_client ON case_file(client_id);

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

CREATE TABLE IF NOT EXISTS case_generation (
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
);

CREATE TABLE IF NOT EXISTS case_deadline (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  label TEXT NOT NULL,
  due_date TEXT NOT NULL,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'echeance',
  source_document_id TEXT,
  source_excerpt TEXT,
  done_at TEXT,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);
CREATE INDEX IF NOT EXISTS idx_case_deadline_case ON case_deadline(cabinet_id, case_id);

CREATE TABLE IF NOT EXISTS case_note (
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
);
CREATE INDEX IF NOT EXISTS idx_case_note_case ON case_note(cabinet_id, case_id);

CREATE TABLE IF NOT EXISTS document_template (
  id TEXT PRIMARY KEY,
  cabinet_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('courrier','acte','convention')),
  body TEXT NOT NULL DEFAULT '',
  is_builtin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (cabinet_id) REFERENCES cabinet(id)
);
CREATE INDEX IF NOT EXISTS idx_document_template_cabinet ON document_template(cabinet_id);

CREATE TABLE IF NOT EXISTS time_entry (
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
);
CREATE INDEX IF NOT EXISTS idx_time_entry_case ON time_entry(cabinet_id, case_id);

CREATE TABLE IF NOT EXISTS fee_agreement (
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
);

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
  client_id TEXT,
  FOREIGN KEY (account_id) REFERENCES mail_account(id),
  FOREIGN KEY (folder_id) REFERENCES mail_folder(id),
  FOREIGN KEY (case_id) REFERENCES case_file(id),
  FOREIGN KEY (client_id) REFERENCES client(id)
);
CREATE INDEX IF NOT EXISTS idx_mail_thread_folder ON mail_thread(folder_id, last_message_at);
CREATE INDEX IF NOT EXISTS idx_mail_thread_client ON mail_thread(client_id, last_message_at);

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
  content_id TEXT,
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

CREATE TABLE IF NOT EXISTS ai_model_settings (
  cabinet_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL DEFAULT 'local',
  provider TEXT NOT NULL DEFAULT 'openrouter',
  model_id TEXT NOT NULL,
  api_key_blob TEXT,
  consent_at TEXT,
  consent_version INTEGER,
  context_limit INTEGER,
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

CREATE TABLE IF NOT EXISTS link_paired_device (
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
);
CREATE INDEX IF NOT EXISTS idx_link_device_status ON link_paired_device(status);

CREATE TABLE IF NOT EXISTS link_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  device_id TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
`;
