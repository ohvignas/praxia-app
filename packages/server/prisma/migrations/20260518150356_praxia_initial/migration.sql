-- CreateTable
CREATE TABLE "cabinet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "api_key_keychain_ref" TEXT,
    "salt_for_case_ref_hash" TEXT,
    "cloud_user_id" TEXT,
    "plan" TEXT NOT NULL DEFAULT 'solo',
    "max_seats" INTEGER NOT NULL DEFAULT 1,
    "jurisdiction" TEXT NOT NULL DEFAULT 'FR',
    "pack_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_sync_at" DATETIME
);

-- CreateTable
CREATE TABLE "praxia_device" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cabinet_id" TEXT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "os_family" TEXT NOT NULL,
    "ram_gb" INTEGER,
    "cpu_arch" TEXT,
    "gpu_info" TEXT,
    "selected_llm_model" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "revoked_at" DATETIME,
    "revoked_by_id" INTEGER,
    "revocation_reason" TEXT,
    "registered_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_heartbeat_at" DATETIME,
    CONSTRAINT "praxia_device_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "praxia_device_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "praxia_device_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "case_file" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cabinet_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "client_name" TEXT,
    "sensitivity" TEXT NOT NULL DEFAULT 'medium',
    "jurisdiction" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_by_id" INTEGER NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" DATETIME,
    CONSTRAINT "case_file_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "case_file_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "case_file_member" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "case_file_id" TEXT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "access_level" TEXT NOT NULL DEFAULT 'collaborator',
    "added_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "added_by_id" INTEGER NOT NULL,
    CONSTRAINT "case_file_member_case_file_id_fkey" FOREIGN KEY ("case_file_id") REFERENCES "case_file" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "case_file_member_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "case_file_member_added_by_id_fkey" FOREIGN KEY ("added_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "tag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cabinet_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "color" TEXT,
    CONSTRAINT "tag_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "case_file_tag" (
    "case_file_id" TEXT NOT NULL,
    "tag_id" TEXT NOT NULL,

    PRIMARY KEY ("case_file_id", "tag_id"),
    CONSTRAINT "case_file_tag_case_file_id_fkey" FOREIGN KEY ("case_file_id") REFERENCES "case_file" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "case_file_tag_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tag" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "llm_model" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "family" TEXT NOT NULL,
    "version" TEXT,
    "quantization" TEXT,
    "size_bytes" BIGINT,
    "min_ram_gb" INTEGER,
    "ollama_pull_id" TEXT,
    "checksum_sha256" TEXT,
    "status" TEXT NOT NULL DEFAULT 'available',
    "installed_at" DATETIME
);

-- CreateTable
CREATE TABLE "praxia_api_key" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider_slug" TEXT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "keychain_ref" TEXT NOT NULL,
    "label" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" DATETIME,
    CONSTRAINT "praxia_api_key_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "routing_policy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cabinet_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "rules_json" TEXT NOT NULL DEFAULT '{}',
    "signature" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "routing_policy_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "charter" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cabinet_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "content_markdown" TEXT NOT NULL,
    "signed_by_id" INTEGER,
    "signed_at" DATETIME,
    "signature_hash" TEXT,
    "documenso_id" TEXT,
    CONSTRAINT "charter_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "charter_signed_by_id_fkey" FOREIGN KEY ("signed_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "cabinet_settings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cabinet_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value_json" TEXT NOT NULL DEFAULT '{}',
    "synced_at" DATETIME,
    CONSTRAINT "cabinet_settings_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "api_token" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cabinet_id" TEXT NOT NULL,
    "created_by_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "scopes_json" TEXT NOT NULL DEFAULT '[]',
    "rate_limit_tokens_per_day" INTEGER,
    "rate_limit_requests_per_day" INTEGER,
    "expires_at" DATETIME,
    "revoked_at" DATETIME,
    "revoked_by_id" INTEGER,
    "last_used_at" DATETIME,
    "total_calls" BIGINT NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "api_token_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "api_token_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "api_token_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_id" INTEGER,
    "case_file_id" TEXT,
    "workspace_id" INTEGER,
    "thread_id" INTEGER,
    "message_id" INTEGER,
    "action_type" TEXT NOT NULL,
    "llm_model_id" TEXT,
    "routing_decision" TEXT,
    "routing_reason" TEXT,
    "sensitivity_used" TEXT,
    "tokens_in" INTEGER,
    "tokens_out" INTEGER,
    "duration_ms" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'success',
    "override_justification" TEXT,
    "pii_detected_count" INTEGER NOT NULL DEFAULT 0,
    "pii_blocked_count" INTEGER NOT NULL DEFAULT 0,
    "prompt_excerpt" TEXT,
    "response_excerpt" TEXT,
    "prompt_hash" TEXT,
    "cost_eur" REAL,
    "client_version" TEXT,
    "prev_log_hash" TEXT,
    "entry_hash" TEXT NOT NULL,
    "synced_to_cloud" BOOLEAN NOT NULL DEFAULT false,
    "synced_at" DATETIME,
    CONSTRAINT "audit_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "audit_log_case_file_id_fkey" FOREIGN KEY ("case_file_id") REFERENCES "case_file" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "audit_log_llm_model_id_fkey" FOREIGN KEY ("llm_model_id") REFERENCES "llm_model" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "pii_detection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "audit_log_id" TEXT NOT NULL,
    "pii_type" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "start_offset" INTEGER NOT NULL,
    "end_offset" INTEGER NOT NULL,
    "replacement_token" TEXT NOT NULL,
    "confidence" REAL,
    "replaced" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "pii_detection_audit_log_id_fkey" FOREIGN KEY ("audit_log_id") REFERENCES "audit_log" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "cloud_sync_queue" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "audit_log_id" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_attempt_at" DATETIME,
    "last_error" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" DATETIME,
    CONSTRAINT "cloud_sync_queue_audit_log_id_fkey" FOREIGN KEY ("audit_log_id") REFERENCES "audit_log" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "compliance_score_history" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cabinet_id" TEXT NOT NULL,
    "user_id" INTEGER,
    "period" TEXT NOT NULL,
    "period_start" DATETIME NOT NULL,
    "period_end" DATETIME NOT NULL,
    "score" INTEGER NOT NULL,
    "factors_json" TEXT NOT NULL DEFAULT '{}',
    "computed_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "compliance_score_history_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "compliance_score_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "report" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cabinet_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "period_start" DATETIME NOT NULL,
    "period_end" DATETIME NOT NULL,
    "file_path" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "encryption_key_ref" TEXT,
    "uploaded_to_cloud" BOOLEAN NOT NULL DEFAULT false,
    "cloud_blob_id" TEXT,
    "documenso_id" TEXT,
    "generated_by_id" INTEGER NOT NULL,
    "generated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "report_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "report_generated_by_id_fkey" FOREIGN KEY ("generated_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "agent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cabinet_id" TEXT NOT NULL,
    "template_slug" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "description" TEXT,
    "avatar_asset_url" TEXT,
    "system_prompt" TEXT NOT NULL,
    "allowed_tools_json" TEXT NOT NULL DEFAULT '[]',
    "allowed_sources_json" TEXT NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'active',
    "trigger_type" TEXT NOT NULL DEFAULT 'manual',
    "cron_expression" TEXT,
    "event_trigger" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_run_at" DATETIME,
    CONSTRAINT "agent_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "agent_run" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "agent_id" TEXT NOT NULL,
    "triggered_by" TEXT NOT NULL,
    "started_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'running',
    "output_summary" TEXT,
    "output_full_path" TEXT,
    "tokens_total" INTEGER,
    "duration_ms" INTEGER,
    "audit_log_id" TEXT,
    "results_count" INTEGER,
    CONSTRAINT "agent_run_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agent" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "agent_run_audit_log_id_fkey" FOREIGN KEY ("audit_log_id") REFERENCES "audit_log" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" INTEGER NOT NULL,
    "cabinet_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'info',
    "title" TEXT NOT NULL,
    "body" TEXT,
    "related_entity_type" TEXT,
    "related_entity_id" TEXT,
    "read_at" DATETIME,
    "action_url" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" DATETIME,
    CONSTRAINT "notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "notification_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_users" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "username" TEXT,
    "password" TEXT NOT NULL,
    "pfpFilename" TEXT,
    "role" TEXT NOT NULL DEFAULT 'default',
    "suspended" INTEGER NOT NULL DEFAULT 0,
    "seen_recovery_codes" BOOLEAN DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUpdatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dailyMessageLimit" INTEGER,
    "bio" TEXT DEFAULT '',
    "web_push_subscription_config" TEXT,
    "cabinet_id" TEXT,
    "praxia_role" TEXT DEFAULT 'lawyer',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deactivated_at" DATETIME,
    "email" TEXT,
    "full_name" TEXT,
    "last_active_at" DATETIME,
    CONSTRAINT "users_cabinet_id_fkey" FOREIGN KEY ("cabinet_id") REFERENCES "cabinet" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_users" ("bio", "createdAt", "dailyMessageLimit", "id", "lastUpdatedAt", "password", "pfpFilename", "role", "seen_recovery_codes", "suspended", "username", "web_push_subscription_config") SELECT "bio", "createdAt", "dailyMessageLimit", "id", "lastUpdatedAt", "password", "pfpFilename", "role", "seen_recovery_codes", "suspended", "username", "web_push_subscription_config" FROM "users";
DROP TABLE "users";
ALTER TABLE "new_users" RENAME TO "users";
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");
CREATE TABLE "new_workspaces" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "vectorTag" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openAiTemp" REAL,
    "openAiHistory" INTEGER NOT NULL DEFAULT 20,
    "lastUpdatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openAiPrompt" TEXT,
    "similarityThreshold" REAL DEFAULT 0.25,
    "chatProvider" TEXT,
    "chatModel" TEXT,
    "topN" INTEGER DEFAULT 4,
    "chatMode" TEXT DEFAULT 'chat',
    "pfpFilename" TEXT,
    "agentProvider" TEXT,
    "agentModel" TEXT,
    "queryRefusalResponse" TEXT,
    "vectorSearchMode" TEXT DEFAULT 'default',
    "case_file_id" TEXT,
    "default_sensitivity" TEXT DEFAULT 'medium',
    CONSTRAINT "workspaces_case_file_id_fkey" FOREIGN KEY ("case_file_id") REFERENCES "case_file" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_workspaces" ("agentModel", "agentProvider", "chatMode", "chatModel", "chatProvider", "createdAt", "id", "lastUpdatedAt", "name", "openAiHistory", "openAiPrompt", "openAiTemp", "pfpFilename", "queryRefusalResponse", "similarityThreshold", "slug", "topN", "vectorSearchMode", "vectorTag") SELECT "agentModel", "agentProvider", "chatMode", "chatModel", "chatProvider", "createdAt", "id", "lastUpdatedAt", "name", "openAiHistory", "openAiPrompt", "openAiTemp", "pfpFilename", "queryRefusalResponse", "similarityThreshold", "slug", "topN", "vectorSearchMode", "vectorTag" FROM "workspaces";
DROP TABLE "workspaces";
ALTER TABLE "new_workspaces" RENAME TO "workspaces";
CREATE UNIQUE INDEX "workspaces_slug_key" ON "workspaces"("slug");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "praxia_device_cabinet_id_last_heartbeat_at_idx" ON "praxia_device"("cabinet_id", "last_heartbeat_at");

-- CreateIndex
CREATE INDEX "case_file_cabinet_id_status_idx" ON "case_file"("cabinet_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "case_file_cabinet_id_reference_key" ON "case_file"("cabinet_id", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "case_file_member_case_file_id_user_id_key" ON "case_file_member"("case_file_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "tag_cabinet_id_label_key" ON "tag"("cabinet_id", "label");

-- CreateIndex
CREATE UNIQUE INDEX "llm_model_slug_key" ON "llm_model"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "cabinet_settings_cabinet_id_key_key" ON "cabinet_settings"("cabinet_id", "key");

-- CreateIndex
CREATE INDEX "audit_log_timestamp_idx" ON "audit_log"("timestamp");

-- CreateIndex
CREATE INDEX "audit_log_user_id_timestamp_idx" ON "audit_log"("user_id", "timestamp");

-- CreateIndex
CREATE INDEX "audit_log_case_file_id_timestamp_idx" ON "audit_log"("case_file_id", "timestamp");

-- CreateIndex
CREATE INDEX "audit_log_routing_decision_idx" ON "audit_log"("routing_decision");

-- CreateIndex
CREATE INDEX "cloud_sync_queue_status_attempts_idx" ON "cloud_sync_queue"("status", "attempts");

-- CreateIndex
CREATE INDEX "agent_run_agent_id_started_at_idx" ON "agent_run"("agent_id", "started_at");
