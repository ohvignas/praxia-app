import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openEncryptedDb } from "@praxia/storage";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SCHEMA_VERSION } from "../../src/persistence/schema.js";

let dataDir: string;
let key: Buffer;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "praxia-graphmig-")); key = randomBytes(32); });
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));
const dbPath = () => join(dataDir, "praxia.db");
const cols = (db: ReturnType<typeof openPraxiaDb>) =>
  (db.pragma("table_info(agent_def)") as Array<{ name: string }>).map((c) => c.name);

describe("agent_def graph/status migration", () => {
  it("fresh db has graph and status columns", () => {
    const db = openPraxiaDb({ path: dbPath(), key });
    expect(cols(db)).toEqual(expect.arrayContaining(["graph", "status"]));
    db.close();
  });

  it("adds graph/status to an agent_def table already at v5 (case-tasks migration) without those columns", () => {
    // Simulate the real version-collision case: a DB migrated by the v5 that added
    // case_task/case_deadline (origin/main) — user_version=5 but agent_def has no graph/status.
    // With SCHEMA_VERSION=8 (v6 agent graph/status + v7 profile + v8 mail tables, merged) the
    // migration must still run (5 < 8) and add the columns.
    const raw = openEncryptedDb({ path: dbPath(), key, readonly: false });
    raw.exec(`CREATE TABLE cabinet (id TEXT PRIMARY KEY, name TEXT NOT NULL, jurisdiction_id TEXT, license_key TEXT, activated INTEGER, is_seed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);`);
    raw.exec(`CREATE TABLE agent_def (id TEXT PRIMARY KEY, cabinet_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, system_prompt TEXT NOT NULL, model TEXT NOT NULL, is_seed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);`);
    raw.pragma("user_version = 5");
    raw.close();

    const db = openPraxiaDb({ path: dbPath(), key });
    expect(cols(db)).toEqual(expect.arrayContaining(["graph", "status"]));
    expect(db.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    db.close();
  });

  it("adds updated_at and published_version columns to an older agent_def", () => {
    const raw = openEncryptedDb({ path: dbPath(), key, readonly: false });
    raw.exec(`CREATE TABLE cabinet (id TEXT PRIMARY KEY, name TEXT NOT NULL, jurisdiction_id TEXT, license_key TEXT, activated INTEGER, is_seed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);`);
    raw.exec(`CREATE TABLE agent_def (id TEXT PRIMARY KEY, cabinet_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, system_prompt TEXT NOT NULL, model TEXT NOT NULL, graph TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[]}', status TEXT NOT NULL DEFAULT 'draft', is_seed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);`);
    raw.pragma("user_version = 6");
    raw.close();
    const db = openPraxiaDb({ path: dbPath(), key });
    expect(cols(db)).toEqual(expect.arrayContaining(["updated_at", "published_version"]));
    expect(db.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    db.close();
  });
});
