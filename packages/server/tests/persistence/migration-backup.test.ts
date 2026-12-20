import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PraxiaEncryptionError, openEncryptedDb } from "@praxia/storage";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import {
  MIGRATION_BACKUPS_TO_KEEP,
  PraxiaMigrationError,
  openPraxiaDb,
  restoreDbBackup,
} from "../../src/persistence/db.js";
import {
  InsufficientDiskSpaceError,
  MIGRATION_STATUS_MESSAGE,
  bytesNeededFor,
  createVerifiedBackup,
  pruneMigrationBackups,
  removeStaleRestoreCopies,
  type MigrationEvent,
} from "../../src/persistence/migration-backup.js";
import { SCHEMA_VERSION } from "../../src/persistence/schema.js";
import { SCHEMA_VERSION_018, openPraxiaDb018 } from "./fixtures/praxia-0.1.8-db.js";

// Base au schéma EXACT de la 0.1.8 (user_version 14), construite par le vrai code 0.1.8 figé
// (fixtures/praxia-0.1.8-db.ts), puis remplie de données réalistes.

const key = randomBytes(32);
const dirs: string[] = [];

function tmpDir(): string {
  const d = mkdtempSync(join(tmpdir(), "praxia-migbak-"));
  dirs.push(d);
  return d;
}

afterEach(() => {
  vi.useRealTimers();
  for (const d of dirs.splice(0)) {
    try {
      chmodSync(d, 0o755);
    } catch {
      /* ignore */
    }
    rmSync(d, { recursive: true, force: true });
  }
});

function seedV14(db: DatabaseType): void {
  const now = "2026-10-01T09:00:00.000Z";
  db.prepare("INSERT INTO cabinet (id,name,jurisdiction_id,is_seed,created_at) VALUES (?,?,?,?,?)").run("cab-1", "Cabinet Dupont & Associés", "FR", 0, now);
  db.prepare("INSERT INTO member (id,cabinet_id,name,email,role,seat_status,is_seed,created_at) VALUES (?,?,?,?,?,?,?,?)").run("m1", "cab-1", "Me Dupont", "dupont@cabinet.fr", "owner", "active", 0, now);
  db.prepare("INSERT INTO profile (cabinet_id,display_name,barreau,toque,specialties,phone,email,updated_at) VALUES (?,?,?,?,?,?,?,?)").run("cab-1", "Marie Dupont", "Paris", "B0123", '["droit du travail","droit de la famille"]', "0140000000", "marie@cabinet.fr", now);
  const insClient = db.prepare("INSERT INTO client (id,cabinet_id,name,contact,is_seed,created_at) VALUES (?,?,?,?,?,?)");
  insClient.run("cl1", "cab-1", "Société Martin SARL", "contact@martin.fr", 0, now);
  insClient.run("cl2", "cab-1", "Mme Léa Bernard", "lea.bernard@mail.fr", 0, now);
  const insCase = db.prepare(
    "INSERT INTO case_file (id,cabinet_id,client_id,reference,client_name,matter,sensitivity,jurisdiction_id,created_by_id,is_seed,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  );
  insCase.run("ca1", "cab-1", "cl1", "2026-0001", "Société Martin SARL", "Licenciement économique – accents é è à ç « test »", "high", "FR", 1, 0, now);
  insCase.run("ca2", "cab-1", "cl2", "2026-0002", "Mme Léa Bernard", "Divorce par consentement mutuel", "medium", "FR", 1, 0, now);
  insCase.run("ca3", "cab-1", "cl1", "2026-0003", "Société Martin SARL", "Bail commercial", "low", null, 1, 0, now);
  db.prepare("INSERT INTO case_task (id,cabinet_id,case_id,title,done,is_seed,created_at) VALUES (?,?,?,?,?,?,?)").run("t1", "cab-1", "ca1", "Relire le contrat", 0, 0, now);
  db.prepare("INSERT INTO case_task (id,cabinet_id,case_id,title,done,is_seed,created_at) VALUES (?,?,?,?,?,?,?)").run("t2", "cab-1", "ca2", "Rédiger la convention", 1, 0, now);
  const insDl = db.prepare("INSERT INTO case_deadline (id,cabinet_id,case_id,label,due_date,is_seed,created_at) VALUES (?,?,?,?,?,?,?)");
  insDl.run("d1", "cab-1", "ca1", "Dépôt des conclusions", "2026-12-15", 0, now);
  insDl.run("d2", "cab-1", "ca2", "Audience JAF", "2027-01-20", 0, now);
  db.prepare("INSERT INTO message (id,cabinet_id,author_name,body,case_id,read,is_seed,created_at) VALUES (?,?,?,?,?,?,?,?)").run("msg1", "cab-1", "Me Dupont", "Pense à appeler le client demain.", "ca1", 0, 0, now);
  db.prepare("INSERT INTO agent_def (id,cabinet_id,name,description,system_prompt,model,graph,status,is_seed,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run("ag1", "cab-1", "Relecteur", "Relit les actes", "Tu relis.", "local", '{"nodes":[{"id":"n1"}],"edges":[]}', "draft", 0, now);
  db.prepare("INSERT INTO agent_run (id,cabinet_id,agent_id,status,started_at,finished_at,error) VALUES (?,?,?,?,?,NULL,NULL)").run("r1", "cab-1", "ag1", "done", now);
  db.prepare("INSERT INTO agent_run_step (id,run_id,node_id,node_label,status,output,error,ordinal) VALUES (?,?,?,?,?,?,?,?)").run("s1", "r1", "n1", "Étape", "done", "ok", null, 0);
  db.prepare("INSERT INTO web_search_settings (cabinet_id,provider,perplexity_key_blob,updated_at) VALUES (?,?,?,?)").run("cab-1", "duckduckgo", null, now);
  // Mails (pièces jointes avec contenu binaire)
  db.prepare("INSERT INTO mail_account (id,cabinet_id,provider,email,display_name,auth_blob,status,sync_cursor,is_seed,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run("acc1", "cab-1", "imap", "marie@cabinet.fr", "Marie", "blob-chiffré", "connected", null, 0, now);
  db.prepare("INSERT INTO mail_folder (id,account_id,remote_id,name,role,unread_count) VALUES (?,?,?,?,?,?)").run("f1", "acc1", "INBOX", "Réception", "inbox", 1);
  db.prepare("INSERT INTO mail_thread (id,account_id,folder_id,remote_id,subject,snippet,last_message_at,unread,has_attachments,case_id) VALUES (?,?,?,?,?,?,?,?,?,?)").run("th1", "acc1", "f1", "r-th1", "Pièces du dossier Martin", "Veuillez trouver…", now, 1, 1, "ca1");
  db.prepare("INSERT INTO mail_message (id,thread_id,account_id,remote_id,from_name,from_addr,to_addrs,cc_addrs,date,body_html,body_text,seen,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run("mm1", "th1", "acc1", "r-mm1", "Martin", "martin@client.fr", '["marie@cabinet.fr"]', null, now, "<p>Bonjour</p>", "Bonjour", 0, now);
  db.prepare("INSERT INTO mail_attachment (id,message_id,filename,mime,size,blob_path,remote_id,content) VALUES (?,?,?,?,?,?,?,?)").run("att1", "mm1", "contrat.pdf", "application/pdf", 8, null, "r-att1", Buffer.from([0, 1, 2, 250, 251, 252, 253, 254]));
  // Conversations de l'agent (+ compaction)
  db.prepare("INSERT INTO agent_thread (id,cabinet_id,case_id,title,status,pinned,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").run("at1", "cab-1", "ca1", "Analyse du licenciement", "regular", 1, now, now);
  const insMsg = db.prepare("INSERT INTO agent_thread_message (id,thread_id,parent_id,format,content,created_at,feedback) VALUES (?,?,?,?,?,?,?)");
  insMsg.run("atm1", "at1", null, "user", "Quels sont les délais ?", now, null);
  insMsg.run("atm2", "at1", "atm1", "assistant", "Le délai de prescription est de 12 mois (art. L1471-1 du Code du travail).", now, "up");
  db.prepare("INSERT INTO agent_thread_summary (thread_id,summary,covers_up_to,summary_tokens,updated_at) VALUES (?,?,?,?,?)").run("at1", "Résumé", "atm2", 42, now);
  db.prepare("INSERT INTO agent_thread_message_vector (thread_id,message_id,embedding,dim,created_at) VALUES (?,?,?,?,?)").run("at1", "atm1", Buffer.from(new Float32Array([0.1, 0.2, 0.3]).buffer), 3, now);
  // Notifications
  const insN = db.prepare("INSERT INTO notification (id,cabinet_id,type,severity,title,body,related_entity_type,related_entity_id,action_url,dedup_key,read_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
  insN.run("n1", "cab-1", "echeance", "warning", "Échéance dans 3 jours", "Dépôt des conclusions", "deadline", "d1", "/cases/ca1", "dl:d1:3", null, now);
  insN.run("n2", "cab-1", "system", "info", "Bienvenue", "", null, null, null, null, now, now);
}

function buildV14(path: string): void {
  const db = openPraxiaDb018({ path, key });
  expect(db.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION_018);
  seedV14(db);
  db.close();
}

type Dump = Record<string, { columns: string[]; rows: string[] }>;

const toStr = (v: unknown): string => (Buffer.isBuffer(v) ? `blob:${v.toString("hex")}` : JSON.stringify(v));

/** Dump table par table, aux colonnes données (ou toutes). Les BLOB sont comparés octet par octet. */
function dump(path: string, columnsByTable?: Record<string, string[]>): Dump {
  const db = openEncryptedDb({ path, key, readonly: true });
  try {
    const out: Dump = {};
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
    for (const t of columnsByTable ? Object.keys(columnsByTable) : tables) {
      const cols = columnsByTable?.[t] ?? (db.pragma(`table_info(${t})`) as { name: string }[]).map((c) => c.name);
      const rows = db.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(",")} FROM "${t}" ORDER BY 1,2`).raw().all() as unknown[][];
      out[t] = { columns: cols, rows: rows.map((r) => r.map(toStr).join("|")) };
    }
    return out;
  } finally {
    db.close();
  }
}

function columnsOf(d: Dump): Record<string, string[]> {
  return Object.fromEntries(Object.entries(d).map(([t, v]) => [t, v.columns]));
}

function backupsIn(dir: string): string[] {
  return readdirSync(dir).filter((f) => f.startsWith("praxia.db.backup-") && !f.endsWith(".source")).sort();
}

describe("sauvegarde automatique avant migration de schéma", () => {
  it("migre une base 0.1.8 (v14) vers la version courante sans perdre ni altérer une seule donnée, après sauvegarde vérifiée", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const before = dump(path);
    expect(Object.keys(before).length).toBeGreaterThan(15);
    expect(before.notification!.rows).toHaveLength(2);

    const db = openPraxiaDb({ path, key });
    expect(db.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    expect(db.pragma("integrity_check", { simple: true })).toBe("ok");
    db.close();

    // Chaque ligne et chaque colonne d'origine, identiques (les colonnes ajoutées par la migration ne comptent pas).
    const after = dump(path, columnsOf(before));
    for (const table of Object.keys(before)) {
      expect(after[table]!.rows, `table ${table}`).toEqual(before[table]!.rows);
    }

    // Sauvegarde : nom horodaté + version source, chiffrée, lisible avec la clé, à l'état v14.
    const backups = backupsIn(dir);
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/^praxia\.db\.backup-v14-\d{8}T\d{6}Z$/);
    const backupPath = join(dir, backups[0]!);
    expect(readFileSync(backupPath).subarray(0, 15).toString("latin1")).not.toBe("SQLite format 3");
    const bk = openEncryptedDb({ path: backupPath, key, readonly: true });
    expect(bk.pragma("user_version", { simple: true })).toBe(14);
    expect(bk.pragma("integrity_check", { simple: true })).toBe("ok");
    bk.close();
    expect(dump(backupPath)).toEqual(before);
  });

  it("nomme la sauvegarde avec la version source et l'horodatage UTC", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T10:15:00Z"));
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    openPraxiaDb({ path, key }).close();
    expect(backupsIn(dir)).toEqual(["praxia.db.backup-v14-20261124T101500Z"]);
  });

  it("ne sauvegarde pas une base neuve ni une base déjà à jour", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    openPraxiaDb({ path, key }).close(); // fichier absent -> base neuve
    expect(backupsIn(dir)).toEqual([]);
    openPraxiaDb({ path, key }).close(); // déjà à jour
    expect(backupsIn(dir)).toEqual([]);
  });

  it("ne sauvegarde pas une base présente mais vide (user_version 0, aucune table)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    openEncryptedDb({ path, key }).close();
    openPraxiaDb({ path, key }).close();
    expect(backupsIn(dir)).toEqual([]);
  });

  it(`ne conserve que les ${String(MIGRATION_BACKUPS_TO_KEEP)} dernières sauvegardes de migration, sans toucher aux autres fichiers`, () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const old = ["20260101T000000Z", "20260201T000000Z", "20260301T000000Z", "20260401T000000Z"].map((s) => `praxia.db.backup-v10-${s}`);
    for (const f of old) writeFileSync(join(dir, f), "ancienne sauvegarde");
    writeFileSync(join(dir, "praxia.db.backup-manuel"), "export manuel de l'avocat");
    writeFileSync(join(dir, "autre.txt"), "autre");

    openPraxiaDb({ path, key }).close();

    const kept = backupsIn(dir).filter((f) => /-v\d+-\d{8}T\d{6}Z$/.test(f));
    // Test existant modifié : rétention passée de 3 à 2 (relecture #608) — la copie du jour + une autre.
    // Modifié de nouveau (contre-relecture 2 de #608) : de chaque version source on garde la PLUS ANCIENNE copie
    // (l'état d'avant la première tentative), donc v10-20260101 et non plus v10-20260401.
    expect(MIGRATION_BACKUPS_TO_KEEP).toBe(2);
    expect(kept).toHaveLength(MIGRATION_BACKUPS_TO_KEEP);
    expect(kept).toContain("praxia.db.backup-v10-20260101T000000Z");
    expect(kept.some((f) => f.startsWith("praxia.db.backup-v14-"))).toBe(true);
    expect(existsSync(join(dir, "praxia.db.backup-manuel"))).toBe(true);
    expect(existsSync(join(dir, "autre.txt"))).toBe(true);
  });

  it("migration interrompue au milieu : base restaurée à l'identique (v14, mêmes données), erreur typée avec message pour l'avocat", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    // Affaire orpheline (client_id NULL) + déclencheur qui fait échouer le rattrapage de fin de migration :
    // toutes les modifications de schéma ont déjà eu lieu quand l'erreur survient.
    const raw = openEncryptedDb({ path, key });
    raw.prepare("INSERT INTO case_file (id,cabinet_id,client_id,reference,client_name,matter,sensitivity,created_by_id,is_seed,created_at) VALUES ('ca-orph','cab-1',NULL,'2026-0099','Orphelin SA','x','low',1,0,'2026-10-02')").run();
    raw.exec("CREATE TRIGGER boom BEFORE INSERT ON client BEGIN SELECT RAISE(ABORT, 'panne simulée en cours de migration'); END");
    raw.close();
    const before = dump(path);

    let thrown: unknown;
    try {
      openPraxiaDb({ path, key });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(PraxiaMigrationError);
    const err = thrown as PraxiaMigrationError;
    expect(err.code).toBe("migration_failed");
    // Test existant modifié (relecture #608) : la migration est transactionnelle, la base rouverte est intacte
    // (ancienne version, même schéma, quick_check ok) : rien n'est recopié, le message le dit.
    expect(err.intact).toBe(true);
    expect(err.restored).toBe(false);
    expect(err.fromVersion).toBe(14);
    expect(err.userMessage).toContain("La mise à jour de vos données a échoué ; vos données n'ont pas été modifiées.");
    expect(err.message).toContain("panne simulée");
    expect(existsSync(err.backupPath!)).toBe(true);

    const after = openEncryptedDb({ path, key, readonly: true });
    expect(after.pragma("user_version", { simple: true })).toBe(14);
    expect(after.pragma("integrity_check", { simple: true })).toBe("ok");
    const tables = (after.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
    expect(tables).not.toContain("case_note");
    after.close();
    expect(dump(path)).toEqual(before);
    // Aucun fichier résiduel (journal, copie temporaire) à côté.
    expect(readdirSync(dir).filter((f) => !f.startsWith("praxia.db.backup-") && f !== "praxia.db")).toEqual([]);

    // La base restaurée reste ouvrable par la 0.1.8.
    openPraxiaDb018({ path, key }).close();
  });

  it("sauvegarde impossible : aucune migration, base intacte, erreur typée", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T10:15:00Z"));
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const before = dump(path);
    // Un répertoire occupe l'emplacement de la copie temporaire : la sauvegarde ne peut pas être écrite.
    const blocker = join(dir, "praxia.db.backup-v14-20261124T101500Z.partial");
    mkdirSync(blocker);
    writeFileSync(join(blocker, "occupe"), "x");

    let thrown: unknown;
    try {
      openPraxiaDb({ path, key });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(PraxiaMigrationError);
    const err = thrown as PraxiaMigrationError;
    expect(err.code).toBe("backup_failed");
    expect(err.restored).toBe(false);
    expect(err.userMessage).toContain("sauvegarde");
    expect(err.userMessage).toContain("n'ont pas été modifiées");

    const raw = openEncryptedDb({ path, key, readonly: true });
    expect(raw.pragma("user_version", { simple: true })).toBe(14);
    raw.close();
    expect(dump(path)).toEqual(before);
  });

  it("une migration qui échoue à chaque lancement ne fait pas grossir les sauvegardes : rotation aussi sur le chemin d'échec", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const old = ["20260101T000000Z", "20260201T000000Z", "20260301T000000Z", "20260401T000000Z"].map((s) => `praxia.db.backup-v10-${s}`);
    for (const f of old) writeFileSync(join(dir, f), "ancienne sauvegarde");
    const raw = openEncryptedDb({ path, key });
    raw.prepare("INSERT INTO case_file (id,cabinet_id,client_id,reference,client_name,matter,sensitivity,created_by_id,is_seed,created_at) VALUES ('ca-orph','cab-1',NULL,'2026-0099','Orphelin SA','x','low',1,0,'2026-10-02')").run();
    raw.exec("CREATE TRIGGER boom BEFORE INSERT ON client BEGIN SELECT RAISE(ABORT, 'panne'); END");
    raw.close();

    for (let i = 0; i < 3; i++) expect(() => openPraxiaDb({ path, key })).toThrow(PraxiaMigrationError);

    const kept = backupsIn(dir);
    expect(kept).toHaveLength(MIGRATION_BACKUPS_TO_KEEP);
    expect(kept.filter((f) => f.includes("-v14-")).length).toBeGreaterThanOrEqual(1);
  });

  it("une autre clé est refusée à l'ouverture de la sauvegarde", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    openPraxiaDb({ path, key }).close();
    const backupPath = join(dir, backupsIn(dir)[0]!);
    expect(() => openEncryptedDb({ path: backupPath, key: randomBytes(32), readonly: true })).toThrow(PraxiaEncryptionError);
  });

  it("restoreDbBackup refuse de renommer par-dessus une base utilisée par un autre processus (-wal / -shm / -journal présents)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    openPraxiaDb({ path, key }).close();
    const backupPath = join(dir, backupsIn(dir)[0]!);
    const before = readFileSync(path);
    writeFileSync(`${path}-wal`, "autre processus");
    expect(() => restoreDbBackup(path, backupPath)).toThrow(/autre processus/);
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it("restoreDbBackup remet une base corrompue à l'identique de la sauvegarde", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const before = dump(path);
    openPraxiaDb({ path, key }).close();
    const backupPath = join(dir, backupsIn(dir)[0]!);

    writeFileSync(path, Buffer.alloc(4096, 7)); // fichier d'origine détruit
    restoreDbBackup(path, backupPath);

    expect(dump(path)).toEqual(before);
    expect(readdirSync(dir).filter((f) => f.includes(".restore-"))).toEqual([]);
  });
});

describe("suites de la relecture indépendante (sauvegarde avant migration)", () => {
  const FINAL_NAME = /-v\d+-\d{8}T\d{6}Z$/;

  it("(a) la rotation n'efface jamais la copie qu'on vient de faire, même si trois sauvegardes portent une date dans le futur (horloge reculée)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T10:15:00Z"));
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const future = ["29990101T000000Z", "29990201T000000Z", "29990301T000000Z"].map((s) => `praxia.db.backup-v10-${s}`);
    for (const f of future) writeFileSync(join(dir, f), "sauvegarde datée du futur");

    openPraxiaDb({ path, key }).close();

    const kept = backupsIn(dir);
    expect(kept).toContain("praxia.db.backup-v14-20261124T101500Z");
    expect(kept).toHaveLength(MIGRATION_BACKUPS_TO_KEEP);
    // Test existant modifié : rétention 2 (avant 3) — la copie du jour + une autre. Modifié de nouveau
    // (contre-relecture 2 de #608) : la plus ancienne copie de la version v10, donc 29990101 et non 29990301.
    expect(kept).toContain("praxia.db.backup-v10-29990101T000000Z");
  });

  it("(c) restauration après échec : une migration qui abîme la base HORS transaction est annulée par la restauration de la copie", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const before = dump(path);

    let thrown: unknown;
    try {
      openPraxiaDb({
        path,
        key,
        // Point d'injection de test : dégât validé (hors transaction) puis échec, comme une panne en cours de route.
        afterBackup: (db) => {
          db.exec("DROP TABLE case_task");
          throw new Error("panne après dégât non transactionnel");
        },
      });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(PraxiaMigrationError);
    expect((thrown as PraxiaMigrationError).restored).toBe(true);
    expect((thrown as PraxiaMigrationError).intact).toBe(false);
    expect(dump(path)).toEqual(before);
    // La base abîmée n'est pas écrasée : renommée sur place en .failed-<horodatage> avant la restauration.
    expect(readdirSync(dir).filter((f) => /^praxia\.db\.failed-\d{8}T\d{6}Z$/.test(f))).toHaveLength(1);
  });

  it("(c) vérification de la copie : un user_version qui ne correspond pas est refusé et aucune copie ne subsiste", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const db = openEncryptedDb({ path, key });
    expect(() => createVerifiedBackup(db, path, key, 99)).toThrow(/user_version/);
    db.close();
    expect(readdirSync(dir).filter((f) => f.startsWith("praxia.db.backup-"))).toEqual([]);
  });

  it("(c) vérification de la copie : un integrity_check qui n'est pas « ok » est refusé et aucune copie ne subsiste", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const db = openEncryptedDb({ path, key });
    expect(() =>
      createVerifiedBackup(db, path, key, SCHEMA_VERSION_018, {
        // Point d'injection de test : la copie s'ouvre, a le bon user_version, mais son contenu est incohérent.
        afterCopy: (copyPath) => {
          const c = openEncryptedDb({ path: copyPath, key });
          // Mode défensif coupé (copie de test uniquement) : on retire les index du schéma, leurs pages restent.
          c.unsafeMode(true);
          c.pragma("writable_schema = ON");
          c.exec("DELETE FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL");
          c.close();
        },
      }),
    ).toThrow(/integrity_check/);
    db.close();
    expect(readdirSync(dir).filter((f) => f.startsWith("praxia.db.backup-"))).toEqual([]);
  });

  it("(d) ne remplace jamais une sauvegarde existante de la même seconde : nom unique, première copie intacte", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T10:15:00Z"));
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const db = openEncryptedDb({ path, key });
    const first = createVerifiedBackup(db, path, key, SCHEMA_VERSION_018);
    const firstBytes = readFileSync(first);
    const second = createVerifiedBackup(db, path, key, SCHEMA_VERSION_018);
    db.close();
    expect(second).not.toBe(first);
    expect(readFileSync(first).equals(firstBytes)).toBe(true);
    expect(backupsIn(dir)).toHaveLength(2);
    expect(backupsIn(dir).every((f) => FINAL_NAME.test(f))).toBe(true);
  });

  it("(e) espace disque insuffisant : refus typé backup_failed avant toute écriture, base intacte, aucune copie", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const before = dump(path);

    let thrown: unknown;
    try {
      openPraxiaDb({ path, key, freeBytes: () => 1024 });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(PraxiaMigrationError);
    const err = thrown as PraxiaMigrationError;
    expect(err.code).toBe("backup_failed");
    expect(err.cause).toBeInstanceOf(InsufficientDiskSpaceError);
    expect(err.userMessage).toContain("espace disque");
    expect(err.userMessage).toContain("n'ont pas été modifiées");
    expect(backupsIn(dir)).toEqual([]);
    expect(dump(path)).toEqual(before);
  });

  it("(e) espace disque suffisant : la sauvegarde et la migration se font", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    openPraxiaDb({ path, key, freeBytes: () => 10 * 1024 ** 3 }).close();
    expect(backupsIn(dir)).toHaveLength(1);
  });

  it("(b) la sauvegarde s'écrit sous un nom temporaire : jamais de fichier nommé comme une sauvegarde valide avant vérification", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const db = openEncryptedDb({ path, key });
    let seenDuringVerification: string[] = [];
    createVerifiedBackup(db, path, key, SCHEMA_VERSION_018, {
      afterCopy: () => {
        seenDuringVerification = readdirSync(dir).filter((f) => f.startsWith("praxia.db.backup-"));
      },
    });
    db.close();
    expect(seenDuringVerification).toHaveLength(1);
    expect(FINAL_NAME.test(seenDuringVerification[0]!)).toBe(false);
    expect(backupsIn(dir)).toHaveLength(1);
    expect(FINAL_NAME.test(backupsIn(dir)[0]!)).toBe(true);
  });

  it("(b) un fichier partiel laissé par un arrêt en pleine sauvegarde n'est jamais pris pour une sauvegarde, et est nettoyé à la sauvegarde suivante", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const partial = join(dir, "praxia.db.backup-v14-20260101T000000Z.partial");
    writeFileSync(partial, "moitié de fichier");
    openPraxiaDb({ path, key }).close();
    expect(existsSync(partial)).toBe(false);
    expect(backupsIn(dir).filter((f) => FINAL_NAME.test(f))).toHaveLength(1);
  });

  it("(b) signale « migration en cours » puis « terminée » au processus principal, et « échec » avec le message pour l'avocat", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const events: MigrationEvent[] = [];
    openPraxiaDb({ path, key, onMigrationEvent: (e) => events.push(e) }).close();
    expect(events.map((e) => e.state)).toEqual(["started", "done"]);
    expect(MIGRATION_STATUS_MESSAGE).toBe("praxia:migration-status");

    const dir2 = tmpDir();
    const path2 = join(dir2, "praxia.db");
    buildV14(path2);
    const failures: MigrationEvent[] = [];
    expect(() => openPraxiaDb({ path: path2, key, freeBytes: () => 1, onMigrationEvent: (e) => failures.push(e) })).toThrow(PraxiaMigrationError);
    expect(failures.map((e) => e.state)).toEqual(["started", "failed"]);
    const failed = failures[1] as Extract<MigrationEvent, { state: "failed" }>;
    expect(failed.code).toBe("backup_failed");
    expect(failed.userMessage).toContain("espace disque");
  });

  it("(b) base existante qui refuse la clé : signale « open-failed » au processus principal, sans rien modifier", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    openPraxiaDb({ path, key }).close();
    const before = readFileSync(path);
    const events: MigrationEvent[] = [];
    const wrongKey = Buffer.alloc(32, 7);
    expect(() => openPraxiaDb({ path, key: wrongKey, onMigrationEvent: (e) => events.push(e) })).toThrow(PraxiaEncryptionError);
    expect(events).toEqual([{ state: "open-failed", code: "wrong_key" }]);
    expect(readFileSync(path)).toEqual(before);
  });

  it("(b) une base neuve ou à jour n'émet aucun signal de migration", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    const events: MigrationEvent[] = [];
    openPraxiaDb({ path, key, onMigrationEvent: (e) => events.push(e) }).close();
    openPraxiaDb({ path, key, onMigrationEvent: (e) => events.push(e) }).close();
    expect(events).toEqual([]);
  });
});

describe("retour arrière : la 0.1.8 rouvre une base passée au schéma courant", () => {
  it("ouvre la base migrée, lit ses données et accepte ses écritures habituelles (insertions, suppression en cascade)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);

    // Version courante : migration, puis usage des nouveautés (colonnes et tables que la 0.1.8 ne connaît pas).
    const cur = openPraxiaDb({ path, key });
    const t = "2026-11-01T08:00:00.000Z";
    cur.prepare("UPDATE client SET kyc_risk = 'eleve', kyc_id_type = 'passeport', kind = 'company' WHERE id = 'cl1'").run();
    cur.prepare("UPDATE case_file SET workflow_status = 'closed', closed_at = ?, opposing_party = 'Adversaire SA', conflict_hits = '[]' WHERE id = 'ca3'").run(t);
    cur.prepare("UPDATE mail_thread SET client_id = 'cl1' WHERE id = 'th1'").run();
    cur.prepare("INSERT INTO case_deadline (id,cabinet_id,case_id,label,due_date,is_seed,created_at,kind,source_excerpt) VALUES ('d3','cab-1','ca3','Audience','2027-02-02',0,?,'audience','extrait')").run(t);
    cur.prepare("INSERT INTO case_note (id,cabinet_id,case_id,title,body,created_at,updated_at) VALUES ('cn1','cab-1','ca3','Entretien','notes',?,?)").run(t, t);
    cur.prepare("INSERT INTO time_entry (id,cabinet_id,case_id,work_date,minutes,created_at) VALUES ('te1','cab-1','ca3','2026-11-01',90,?)").run(t);
    cur.prepare("INSERT INTO fee_agreement (case_id,cabinet_id,mode,hourly_rate_cents,updated_at) VALUES ('ca3','cab-1','horaire',25000,?)").run(t);
    cur.prepare("INSERT INTO case_generation (cabinet_id,case_id,kind,content,generated_at,updated_at) VALUES ('cab-1','ca3','synthese','texte',?,?)").run(t, t);
    cur.prepare("INSERT INTO document_template (id,cabinet_id,name,kind,created_at,updated_at) VALUES ('dt1','cab-1','Mise en demeure','courrier',?,?)").run(t, t);
    cur.prepare("INSERT INTO ai_model_settings (cabinet_id,mode,model_id,consent_version,updated_at) VALUES ('cab-1','online','anthropic/claude',2,?)").run(t);
    cur.close();

    // La 0.1.8 rouvre le même fichier : pas de migration (user_version 29 >= 14), gardes idempotentes.
    const old = openPraxiaDb018({ path, key });
    expect(old.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    expect(old.pragma("foreign_keys", { simple: true })).toBe(1);

    // Lectures de la 0.1.8 (SELECT * / colonnes connues) sur des lignes portant des colonnes qu'elle ignore.
    expect(old.prepare("SELECT * FROM client ORDER BY id").all()).toHaveLength(2);
    expect((old.prepare("SELECT id, reference, client_name, matter FROM case_file WHERE id='ca3'").get() as { id: string }).id).toBe("ca3");
    expect(old.prepare("SELECT id, label, due_date FROM case_deadline WHERE cabinet_id='cab-1'").all()).toHaveLength(3);

    // Écritures habituelles de la 0.1.8 (instructions reprises des stores du tag praxia-app-v0.1.8).
    const now = "2026-11-02T09:00:00.000Z";
    old.prepare("INSERT INTO client (id, cabinet_id, name, contact, is_seed, created_at) VALUES (?,?,?,?,?,?)").run("cl3", "cab-1", "Nouveau client 0.1.8", "x@y.fr", 0, now);
    old.prepare("INSERT INTO case_file (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, jurisdiction_id, created_by_id, is_seed, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run("ca4", "cab-1", "cl3", "2026-0004", "Nouveau client 0.1.8", "Litige", "low", null, 1, 0, now);
    old.prepare("INSERT INTO case_task (id, cabinet_id, case_id, title, done, is_seed, created_at) VALUES (?,?,?,?,0,?,?)").run("t3", "cab-1", "ca4", "Tâche", 0, now);
    old.prepare("INSERT INTO case_deadline (id, cabinet_id, case_id, label, due_date, is_seed, created_at) VALUES (?,?,?,?,?,?,?)").run("d4", "cab-1", "ca4", "Échéance 0.1.8", "2027-03-01", 0, now);
    old.prepare("INSERT INTO member (id, cabinet_id, name, email, role, seat_status, is_seed, created_at) VALUES (?,?,?,?,?,?,?,?)").run("m2", "cab-1", "Collab", "c@cabinet.fr", "member", "active", 0, now);
    old.prepare("INSERT INTO message (id, cabinet_id, author_name, body, case_id, read, is_seed, created_at) VALUES (?,?,?,?,?,0,?,?)").run("msg2", "cab-1", "Me", "ok", "ca4", 0, now);
    old.prepare("INSERT INTO agent_def (id, cabinet_id, name, description, system_prompt, model, graph, status, is_seed, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run("ag2", "cab-1", "A2", "d", "p", "local", "{}", "draft", 0, now);
    old.prepare("INSERT INTO agent_thread (id, cabinet_id, case_id, title, status, pinned, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)").run("at2", "cab-1", "ca4", "Conv", "regular", 0, now, now);
    old.prepare("INSERT INTO agent_thread_message (id, thread_id, parent_id, format, content, created_at) VALUES (?,?,?,?,?,?)").run("atm3", "at2", null, "user", "salut", now);
    old.prepare("INSERT OR IGNORE INTO notification (id,cabinet_id,type,severity,title,body,related_entity_type,related_entity_id,action_url,dedup_key,read_at,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run("n3", "cab-1", "system", "info", "t", "b", null, null, null, "k", null, now);
    old.prepare("INSERT INTO mail_thread (id, account_id, folder_id, remote_id, subject, snippet, last_message_at, unread, has_attachments, case_id) VALUES (?,?,?,?,?,?,?,?,?,?)").run("th2", "acc1", "f1", "r-th2", "Sujet", null, now, 0, 0, null);
    // Suppression d'une affaire qui porte des lignes des nouvelles tables : ON DELETE CASCADE, pas d'erreur de clé étrangère.
    old.prepare("DELETE FROM case_file WHERE id = ? AND cabinet_id = ?").run("ca3", "cab-1");
    expect(old.prepare("SELECT count(*) AS n FROM case_note").get()).toEqual({ n: 0 });
    // Suppression d'un compte mail avec un fil lié à un client (mail_thread.client_id, colonne ignorée de la 0.1.8).
    old.prepare("DELETE FROM mail_attachment WHERE message_id IN (SELECT id FROM mail_message WHERE account_id = ?)").run("acc1");
    old.prepare("DELETE FROM mail_message WHERE account_id = ?").run("acc1");
    old.prepare("DELETE FROM mail_thread WHERE account_id = ?").run("acc1");
    old.prepare("DELETE FROM mail_folder WHERE account_id = ?").run("acc1");
    old.prepare("DELETE FROM mail_account WHERE id = ? AND cabinet_id = ?").run("acc1", "cab-1");
    expect(old.pragma("integrity_check", { simple: true })).toBe("ok");
    expect(old.pragma("foreign_key_check")).toEqual([]);
    old.close();

    // Et la version courante retrouve la base après un passage par la 0.1.8 (sans nouvelle migration ni sauvegarde).
    const again = openPraxiaDb({ path, key });
    expect(again.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    expect(again.prepare("SELECT name FROM client WHERE id='cl3'").get()).toEqual({ name: "Nouveau client 0.1.8" });
    again.close();
    expect(backupsIn(dir)).toHaveLength(1);
  });
});

describe("suites de la relecture adverse de #608", () => {
  it("espace disque : exige environ deux fois la taille de la base (copie + migration), refuse à 1,5 fois", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const size = statSync(path).size;
    let thrown: unknown;
    try {
      openPraxiaDb({ path, key, freeBytes: () => Math.ceil(size * 1.5) + 2 * 1024 * 1024 });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(PraxiaMigrationError);
    expect((thrown as PraxiaMigrationError).cause).toBeInstanceOf(InsufficientDiskSpaceError);
    expect(backupsIn(dir)).toEqual([]);

    openPraxiaDb({ path, key, freeBytes: () => Math.ceil(size * 2.2) + 80 * 1024 * 1024 }).close();
    expect(backupsIn(dir)).toHaveLength(1);
  });

  it("sauvegarde et base restaurée lisibles par le seul propriétaire (0600)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    try {
      openPraxiaDb({ path, key, afterBackup: (db) => { db.exec("DROP TABLE case_task"); throw new Error("panne"); } });
    } catch {
      /* attendu */
    }
    const backup = join(dir, backupsIn(dir)[0]!);
    expect(statSync(backup).mode & 0o777).toBe(0o600);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("une copie de restauration interrompue (praxia.db.restore-<pid>) est nettoyée au lancement suivant", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    openPraxiaDb({ path, key }).close();
    const stale = join(dir, "praxia.db.restore-424242");
    writeFileSync(stale, "moitié de base");
    writeFileSync(join(dir, "praxia.db.restore-notes.txt"), "fichier de l'avocat");
    openPraxiaDb({ path, key }).close();
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(join(dir, "praxia.db.restore-notes.txt"))).toBe(true);
  });

  it("échec transactionnel : la base intacte n'est ni recopiée ni renommée", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const raw = openEncryptedDb({ path, key });
    raw.prepare("INSERT INTO case_file (id,cabinet_id,client_id,reference,client_name,matter,sensitivity,created_by_id,is_seed,created_at) VALUES ('ca-orph','cab-1',NULL,'2026-0099','Orphelin SA','x','low',1,0,'2026-10-02')").run();
    raw.exec("CREATE TRIGGER boom BEFORE INSERT ON client BEGIN SELECT RAISE(ABORT, 'panne'); END");
    raw.close();
    const inodeBefore = statSync(path).ino;
    expect(() => openPraxiaDb({ path, key })).toThrow(PraxiaMigrationError);
    expect(statSync(path).ino).toBe(inodeBefore);
    expect(readdirSync(dir).filter((f) => f.includes(".failed-"))).toEqual([]);
  });
});

describe("contre-relecture 2 de #608", () => {
  function brokenV14(path: string): void {
    buildV14(path);
    const raw = openEncryptedDb({ path, key });
    raw.prepare("INSERT INTO case_file (id,cabinet_id,client_id,reference,client_name,matter,sensitivity,created_by_id,is_seed,created_at) VALUES ('ca-orph','cab-1',NULL,'2026-0099','Orphelin SA','x','low',1,0,'2026-10-02')").run();
    raw.exec("CREATE TRIGGER boom BEFORE INSERT ON client BEGIN SELECT RAISE(ABORT, 'panne'); END");
    raw.close();
  }

  it("espace nécessaire : au moins deux fois la base (copie + migration), plus la marge", () => {
    const size = 1_000_000_000;
    expect(bytesNeededFor(size)).toBeGreaterThanOrEqual(2 * size);
    expect(bytesNeededFor(size)).toBe(Math.ceil(size * 2 * 1.05) + 64 * 1024 * 1024);
    expect(bytesNeededFor(0)).toBe(64 * 1024 * 1024);
  });

  it("message d'espace : indique combien de Go libérer", () => {
    const err = new PraxiaMigrationError({
      code: "backup_failed",
      fromVersion: 14,
      backupPath: null,
      restored: false,
      cause: new InsufficientDiskSpaceError(3_250_000_000, 1_000_000_000),
    });
    expect(err.userMessage).toContain("Libérez au moins 2,3 Go");
  });

  it("restauration : la base abîmée est gardée par lien dur (.failed, même inode) puis remplacée d'un seul renommage", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    openPraxiaDb({ path, key }).close();
    const backup = join(dir, "praxia.db.backup-v14-20260101T000000Z");
    writeFileSync(backup, "contenu de la sauvegarde");
    const inodeBefore = statSync(path).ino;
    let presentBetweenSteps = false;
    restoreDbBackup(path, backup, { beforeReplace: () => { presentBetweenSteps = existsSync(path); } });
    // Entre la mise de côté et le remplacement, la base est toujours là (un arrêt ici ne fait pas créer de base vide).
    expect(presentBetweenSteps).toBe(true);
    const failed = readdirSync(dir).filter((f) => f.startsWith("praxia.db.failed-"));
    expect(failed).toHaveLength(1);
    expect(statSync(join(dir, failed[0]!)).ino).toBe(inodeBefore);
    expect(statSync(path).ino).not.toBe(inodeBefore);
    expect(readFileSync(path, "utf8")).toBe("contenu de la sauvegarde");
  });

  it("restauration : nom .failed unique même dans la même seconde", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-24T10:15:00Z"));
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    writeFileSync(path, "base abîmée");
    writeFileSync(join(dir, "praxia.db.failed-20261124T101500Z"), "échec précédent");
    const backup = join(dir, "praxia.db.backup-v14-20260101T000000Z");
    writeFileSync(backup, "sauvegarde");
    restoreDbBackup(path, backup);
    expect(readFileSync(join(dir, "praxia.db.failed-20261124T101500Z"), "utf8")).toBe("échec précédent");
    expect(readFileSync(join(dir, "praxia.db.failed-20261124T101501Z"), "utf8")).toBe("base abîmée");
  });

  for (const sibling of ["praxia.db.failed-20261124T101500Z", "praxia.db.restore-424242", "praxia.db.backup-v14-20261124T101500Z"]) {
    it(`base absente mais ${sibling} à côté : refus de créer une base neuve, message clair`, () => {
      const dir = tmpDir();
      const path = join(dir, "praxia.db");
      writeFileSync(join(dir, sibling), "copie");
      const events: MigrationEvent[] = [];
      let thrown: unknown;
      try {
        openPraxiaDb({ path, key, onMigrationEvent: (e) => events.push(e) });
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(PraxiaMigrationError);
      const err = thrown as PraxiaMigrationError;
      expect(err.code).toBe("db_missing");
      expect(err.userMessage).toContain("Ne supprimez rien");
      expect(err.userMessage).toContain(sibling);
      expect(existsSync(path)).toBe(false);
      expect(existsSync(join(dir, sibling))).toBe(true);
      expect(events).toEqual([{ state: "failed", code: "db_missing", userMessage: err.userMessage }]);
    });
  }

  it("copie de restauration d'un processus encore vivant : jamais effacée", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    writeFileSync(path, "x");
    const alive = join(dir, `praxia.db.restore-${String(process.pid)}`);
    const dead = join(dir, "praxia.db.restore-424242");
    writeFileSync(alive, "en cours");
    writeFileSync(dead, "reste");
    removeStaleRestoreCopies(path);
    expect(existsSync(alive)).toBe(true);
    expect(existsSync(dead)).toBe(false);
  });

  it("rotation : garde la copie du jour et la plus ancienne copie de la même version source", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    const names = ["v14-20260101T000000Z", "v14-20260201T000000Z", "v14-20260301T000000Z", "v10-20251201T000000Z"].map(
      (n) => `praxia.db.backup-${n}`,
    );
    for (const n of names) writeFileSync(join(dir, n), "copie");
    pruneMigrationBackups(path, 2, join(dir, "praxia.db.backup-v14-20260301T000000Z"));
    expect(backupsIn(dir).sort()).toEqual(["praxia.db.backup-v14-20260101T000000Z", "praxia.db.backup-v14-20260301T000000Z"]);
  });

  it("rotation : la plus ancienne copie de chaque version tant que la place le permet (version la plus récente d'abord)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    const names = ["v14-20260301T000000Z", "v10-20251201T000000Z", "v10-20251215T000000Z", "v8-20250101T000000Z"].map(
      (n) => `praxia.db.backup-${n}`,
    );
    for (const n of names) writeFileSync(join(dir, n), "copie");
    pruneMigrationBackups(path, 2, join(dir, "praxia.db.backup-v14-20260301T000000Z"));
    expect(backupsIn(dir).sort()).toEqual(["praxia.db.backup-v10-20251201T000000Z", "praxia.db.backup-v14-20260301T000000Z"]);
  });

  it("base inchangée depuis une copie vérifiée de la même version : pas de nouvelle copie à chaque essai", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    brokenV14(path);
    for (let i = 0; i < 3; i++) expect(() => openPraxiaDb({ path, key })).toThrow(PraxiaMigrationError);
    expect(backupsIn(dir).filter((f) => f.includes("-v14-"))).toHaveLength(1);
  });

  it("base modifiée depuis la dernière copie : nouvelle copie", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    brokenV14(path);
    expect(() => openPraxiaDb({ path, key })).toThrow(PraxiaMigrationError);
    const [first] = backupsIn(dir);
    // Base modifiée après la copie (ex. retour à l'ancienne version de l'app) : mtime postérieur.
    const later = new Date(statSync(join(dir, first!)).mtimeMs + 5_000);
    utimesSync(path, later, later);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 10_000));
    expect(() => openPraxiaDb({ path, key })).toThrow(PraxiaMigrationError);
    expect(backupsIn(dir).filter((f) => f.includes("-v14-"))).toHaveLength(2);
  });

  it("après un échec « non intacte, non restaurée » : plus aucune rotation (rien n'est effacé)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    // -wal présent au moment de restaurer : restauration refusée → non intacte, non restaurée.
    let thrown: unknown;
    try {
      openPraxiaDb({
        path,
        key,
        afterBackup: (db) => {
          db.exec("DROP TABLE case_task");
          writeFileSync(`${path}-wal`, "");
          throw new Error("panne");
        },
      });
    } catch (e) {
      thrown = e;
    }
    const err = thrown as PraxiaMigrationError;
    expect(err.intact).toBe(false);
    expect(err.restored).toBe(false);
    rmSync(`${path}-wal`, { force: true });
    expect(existsSync(`${path}.migration-unrecovered`)).toBe(true);
    const old = ["20260101T000000Z", "20260201T000000Z", "20260301T000000Z"].map((s) => `praxia.db.backup-v10-${s}`);
    for (const f of old) writeFileSync(join(dir, f), "ancienne sauvegarde");
    try {
      openPraxiaDb({ path, key, afterBackup: () => { throw new Error("encore"); } });
    } catch {
      /* attendu */
    }
    for (const f of old) expect(existsSync(join(dir, f))).toBe(true);
  });
});

describe("build d'essai sur la vraie base : accord explicite avant toute migration (#608)", () => {
  const openV14WithConsent = (migrationConsent: string | undefined) => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const before = dump(path);
    const events: MigrationEvent[] = [];
    let error: unknown = null;
    try {
      openPraxiaDb({ path, key, onMigrationEvent: (e) => events.push(e), ...(migrationConsent !== undefined ? { migrationConsent } : {}) }).close();
    } catch (err) {
      error = err;
    }
    return { dir, path, before, events, error };
  };

  it("accord exigé et absent : refus, demande envoyée à l'app, base et dossier intacts (aucune copie)", () => {
    const { dir, path, before, events, error } = openV14WithConsent("required");
    expect(error).toBeInstanceOf(PraxiaMigrationError);
    expect((error as PraxiaMigrationError).code).toBe("consent_required");
    expect(events).toEqual([{ state: "consent-required", fromVersion: 14, toVersion: SCHEMA_VERSION }]);
    expect(backupsIn(dir)).toEqual([]);
    expect(dump(path)).toEqual(before);
    const db = openEncryptedDb({ path, key, readonly: true });
    expect(db.pragma("user_version", { simple: true })).toBe(14);
    db.close();
  });

  it("accord donné pour exactement ce passage de version : migration normale (avec sauvegarde)", () => {
    const { dir, path, events, error } = openV14WithConsent(`14:${String(SCHEMA_VERSION)}`);
    expect(error).toBeNull();
    expect(events.map((e) => e.state)).toEqual(["started", "done"]);
    expect(backupsIn(dir)).toHaveLength(1);
    const db = openEncryptedDb({ path, key, readonly: true });
    expect(db.pragma("user_version", { simple: true })).toBe(SCHEMA_VERSION);
    db.close();
  });

  it("accord donné pour un autre passage de version : refus", () => {
    const { events, error } = openV14WithConsent(`13:${String(SCHEMA_VERSION)}`);
    expect((error as PraxiaMigrationError).code).toBe("consent_required");
    expect(events[0]?.state).toBe("consent-required");
  });

  it("sans exigence (app normale) : migration sans demande", () => {
    const { events, error } = openV14WithConsent(undefined);
    expect(error).toBeNull();
    expect(events.map((e) => e.state)).toEqual(["started", "done"]);
  });

  it("base neuve ou déjà à jour : aucune demande même si l'accord est exigé", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    const events: MigrationEvent[] = [];
    openPraxiaDb({ path, key, migrationConsent: "required", onMigrationEvent: (e) => events.push(e) }).close();
    openPraxiaDb({ path, key, migrationConsent: "required", onMigrationEvent: (e) => events.push(e) }).close();
    expect(events).toEqual([]);
  });

  it("l'exigence vient par défaut de PRAXIA_MIGRATION_CONSENT (posée par l'app en build d'essai)", () => {
    vi.stubEnv("PRAXIA_MIGRATION_CONSENT", "required");
    try {
      const dir = tmpDir();
      const path = join(dir, "praxia.db");
      buildV14(path);
      expect(() => openPraxiaDb({ path, key, onMigrationEvent: () => undefined })).toThrow(/consent_required/);
      expect(backupsIn(dir)).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("mineurs de la relecture finale de #608 (m3, m5, m6, m7)", () => {
  function brokenV14(path: string): void {
    buildV14(path);
    const raw = openEncryptedDb({ path, key });
    raw.prepare("INSERT INTO case_file (id,cabinet_id,client_id,reference,client_name,matter,sensitivity,created_by_id,is_seed,created_at) VALUES ('ca-orph','cab-1',NULL,'2026-0099','Orphelin SA','x','low',1,0,'2026-10-02')").run();
    raw.exec("CREATE TRIGGER boom BEFORE INSERT ON client BEGIN SELECT RAISE(ABORT, 'panne'); END");
    raw.close();
  }

  it("m3 : lien dur impossible (EPERM, EXDEV, ENOTSUP) → la base abîmée est gardée par une copie, puis remplacée", () => {
    for (const code of ["EPERM", "EXDEV", "ENOTSUP"]) {
      const dir = tmpDir();
      const path = join(dir, "praxia.db");
      buildV14(path);
      const backup = createVerifiedBackup(openEncryptedDb({ path, key, readonly: true }), path, key, 14);
      writeFileSync(path, "base abîmée");
      restoreDbBackup(path, backup, {
        link: () => {
          throw Object.assign(new Error(code), { code });
        },
      });
      const failed = readdirSync(dir).filter((f) => f.startsWith("praxia.db.failed-"));
      expect(failed).toHaveLength(1);
      expect(readFileSync(join(dir, failed[0]!), "utf8")).toBe("base abîmée");
      expect(statSync(join(dir, failed[0]!)).mode & 0o777).toBe(0o600);
      expect(readFileSync(path)).toEqual(readFileSync(backup));
    }
  });

  it("m3 : autre erreur du lien dur (ex. EIO) → restauration refusée, base en place intacte", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const backup = createVerifiedBackup(openEncryptedDb({ path, key, readonly: true }), path, key, 14);
    writeFileSync(path, "base abîmée");
    expect(() =>
      restoreDbBackup(path, backup, {
        link: () => {
          throw Object.assign(new Error("EIO"), { code: "EIO" });
        },
      }),
    ).toThrow(/EIO/);
    expect(readFileSync(path, "utf8")).toBe("base abîmée");
  });

  it("m6 : fsync du dossier impossible après le renommage → la sauvegarde vérifiée est bien rendue (pas un échec de copie)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const db = openEncryptedDb({ path, key, readonly: true });
    const dest = createVerifiedBackup(db, path, key, 14, {
      fsyncDir: () => {
        throw Object.assign(new Error("EINVAL"), { code: "EINVAL" });
      },
    });
    db.close();
    expect(existsSync(dest)).toBe(true);
    const copy = openEncryptedDb({ path: dest, key, readonly: true });
    expect(copy.pragma("user_version", { simple: true })).toBe(14);
    copy.close();
  });

  it("m5 : marqueur « échec non rattrapé » retiré après une migration réussie (version vérifiée)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    writeFileSync(`${path}.migration-unrecovered`, "2026-11-01T00:00:00Z praxia.db.backup-v14-20261101T000000Z\n");
    openPraxiaDb({ path, key, onMigrationEvent: () => undefined }).close();
    expect(existsSync(`${path}.migration-unrecovered`)).toBe(false);
  });

  it("m5 : marqueur conservé tant que la migration échoue", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    brokenV14(path);
    writeFileSync(`${path}.migration-unrecovered`, "x\n");
    expect(() => openPraxiaDb({ path, key, onMigrationEvent: () => undefined })).toThrow(PraxiaMigrationError);
    expect(existsSync(`${path}.migration-unrecovered`)).toBe(true);
  });

  it("m7 : contenu de la base changé sans changer sa date → nouvelle copie (la date seule ne suffit pas)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    brokenV14(path);
    expect(() => openPraxiaDb({ path, key, onMigrationEvent: () => undefined })).toThrow(PraxiaMigrationError);
    expect(backupsIn(dir).filter((f) => f.includes("-v14-"))).toHaveLength(1);
    const before = statSync(path);
    const raw = openEncryptedDb({ path, key });
    raw.prepare("UPDATE case_file SET matter = 'modifié' WHERE id = 'ca-orph'").run();
    raw.close();
    utimesSync(path, before.atime, before.mtime);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 10_000));
    expect(() => openPraxiaDb({ path, key, onMigrationEvent: () => undefined })).toThrow(PraxiaMigrationError);
    expect(backupsIn(dir).filter((f) => f.includes("-v14-"))).toHaveLength(2);
  });

  it("m7 : copie sans empreinte de la base d'origine (ancienne copie, empreinte perdue) → jamais réutilisée", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    brokenV14(path);
    expect(() => openPraxiaDb({ path, key, onMigrationEvent: () => undefined })).toThrow(PraxiaMigrationError);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".source"))) rmSync(join(dir, f));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 10_000));
    expect(() => openPraxiaDb({ path, key, onMigrationEvent: () => undefined })).toThrow(PraxiaMigrationError);
    expect(backupsIn(dir).filter((f) => f.includes("-v14-"))).toHaveLength(2);
  });

  it("m7 : la rotation retire aussi l'empreinte des copies effacées", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    for (const s of ["20260101T000000Z", "20260201T000000Z", "20260301T000000Z"]) {
      writeFileSync(join(dir, `praxia.db.backup-v12-${s}`), "x");
      writeFileSync(join(dir, `praxia.db.backup-v12-${s}.source`), "y");
    }
    pruneMigrationBackups(path, 1);
    expect(readdirSync(dir).sort()).toEqual(["praxia.db.backup-v12-20260101T000000Z", "praxia.db.backup-v12-20260101T000000Z.source"]);
  });
});

describe("relecture de #633 : main périmé + bundle neuf (accord absent sous canal IPC)", () => {
  const run = (env: { ipc: boolean; consent: string | undefined }) => {
    vi.stubEnv("PRAXIA_SECRETS_SOURCE", env.ipc ? "ipc" : "");
    if (env.consent === undefined) vi.stubEnv("PRAXIA_MIGRATION_CONSENT", undefined);
    else vi.stubEnv("PRAXIA_MIGRATION_CONSENT", env.consent);
    try {
      const dir = tmpDir();
      const path = join(dir, "praxia.db");
      buildV14(path);
      const events: MigrationEvent[] = [];
      let code: string | null = null;
      try {
        openPraxiaDb({ path, key, onMigrationEvent: (e) => events.push(e) }).close();
      } catch (err) {
        code = (err as PraxiaMigrationError).code;
      }
      return { code, backups: backupsIn(dir), states: events.map((e) => e.state) };
    } finally {
      vi.unstubAllEnvs();
    }
  };

  it("canal IPC + PRAXIA_MIGRATION_CONSENT absente (main d'avant #608) : accord exigé, rien n'est écrit", () => {
    expect(process.env.PRAXIA_MIGRATION_CONSENT).toBeUndefined();
    const r = run({ ipc: true, consent: undefined });
    expect(r).toEqual({ code: "consent_required", backups: [], states: ["consent-required"] });
  });

  it("canal IPC + PRAXIA_MIGRATION_CONSENT vide (app publiée, main d'après #608) : migration normale", () => {
    const r = run({ ipc: true, consent: "" });
    expect(r.code).toBeNull();
    expect(r.states).toEqual(["started", "done"]);
    expect(r.backups).toHaveLength(1);
  });

  it("canal IPC + « required » (build d'essai sur la vraie base) : accord exigé", () => {
    expect(run({ ipc: true, consent: "required" }).code).toBe("consent_required");
  });

  it("sans canal IPC (navigateur, conteneur, tests) + variable absente : migration normale", () => {
    const r = run({ ipc: false, consent: undefined });
    expect(r.code).toBeNull();
    expect(r.states).toEqual(["started", "done"]);
  });
});

describe("relecture de #633 : copie réutilisée revérifiée, repli sans lien dur, mineurs", () => {
  function brokenV14(path: string): void {
    buildV14(path);
    const raw = openEncryptedDb({ path, key });
    raw.prepare("INSERT INTO case_file (id,cabinet_id,client_id,reference,client_name,matter,sensitivity,created_by_id,is_seed,created_at) VALUES ('ca-orph','cab-1',NULL,'2026-0099','Orphelin SA','x','low',1,0,'2026-10-02')").run();
    raw.exec("CREATE TRIGGER boom BEFORE INSERT ON client BEGIN SELECT RAISE(ABORT, 'panne'); END");
    raw.close();
  }
  const fp = (p: string): string => `${String(statSync(p).size)}:${createHash("sha256").update(readFileSync(p)).digest("hex")}`;
  const v14 = (dir: string) => backupsIn(dir).filter((f) => f.includes("-v14-"));
  const retry = (path: string): void => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 10_000));
    expect(() => openPraxiaDb({ path, key, onMigrationEvent: () => undefined })).toThrow(PraxiaMigrationError);
  };

  it("copie tronquée depuis sa création (date conservée) : jamais réutilisée, une nouvelle copie est faite", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    brokenV14(path);
    expect(() => openPraxiaDb({ path, key, onMigrationEvent: () => undefined })).toThrow(PraxiaMigrationError);
    const [first] = v14(dir);
    const copy = join(dir, first!);
    const st = statSync(copy);
    writeFileSync(copy, readFileSync(copy).subarray(0, 4096));
    utimesSync(copy, st.atime, st.mtime);
    retry(path);
    expect(v14(dir)).toHaveLength(2);
  });

  it("copie abîmée dont l'empreinte enregistrée a été mise à jour : la réouverture avec la clé la refuse", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    brokenV14(path);
    expect(() => openPraxiaDb({ path, key, onMigrationEvent: () => undefined })).toThrow(PraxiaMigrationError);
    const [first] = v14(dir);
    const copy = join(dir, first!);
    const st = statSync(copy);
    const bytes = readFileSync(copy);
    bytes.fill(0x41, 8192, 16384);
    writeFileSync(copy, bytes);
    utimesSync(copy, st.atime, st.mtime);
    const source = JSON.parse(readFileSync(`${copy}.source`, "utf8")) as { db: string; copy: string };
    writeFileSync(`${copy}.source`, JSON.stringify({ ...source, copy: fp(copy) }));
    retry(path);
    expect(v14(dir)).toHaveLength(2);
  });

  it("copie intacte et base inchangée : réutilisée (une seule copie après trois essais)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    brokenV14(path);
    for (let i = 0; i < 3; i++) expect(() => openPraxiaDb({ path, key, onMigrationEvent: () => undefined })).toThrow(PraxiaMigrationError);
    expect(v14(dir)).toHaveLength(1);
  });

  it("dossier sans lien dur : l'espace exigé compte la copie de repli (trois fois la base)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const size = statSync(path).size;
    const db = openEncryptedDb({ path, key, readonly: true });
    try {
      const between = bytesNeededFor(size) + 1;
      expect(() => createVerifiedBackup(db, path, key, 14, { freeBytes: () => between, hardLinks: () => false })).toThrow(InsufficientDiskSpaceError);
      expect(() => createVerifiedBackup(db, path, key, 14, { freeBytes: () => between, hardLinks: () => true })).not.toThrow();
    } finally {
      db.close();
    }
  });

  it("copie de repli écrite en .partial puis renommée : un échec en cours de copie ne laisse rien nommé .failed", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const backup = createVerifiedBackup(openEncryptedDb({ path, key, readonly: true }), path, key, 14);
    writeFileSync(path, "base abîmée");
    expect(() =>
      restoreDbBackup(path, backup, {
        link: () => {
          throw Object.assign(new Error("EPERM"), { code: "EPERM" });
        },
        copy: (_from, to) => {
          writeFileSync(to, "moitié");
          throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
        },
      }),
    ).toThrow(/ENOSPC/);
    expect(readdirSync(dir).filter((f) => f.includes(".failed-"))).toEqual([]);
    expect(readFileSync(path, "utf8")).toBe("base abîmée");
  });

  it("fsync du dossier refusé : une ligne sur stderr (code d'erreur seulement)", () => {
    const dir = tmpDir();
    const path = join(dir, "praxia.db");
    buildV14(path);
    const lines: string[] = [];
    const spy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
      lines.push(String(chunk));
      return true;
    });
    const db = openEncryptedDb({ path, key, readonly: true });
    try {
      createVerifiedBackup(db, path, key, 14, {
        fsyncDir: () => {
          throw Object.assign(new Error("EINVAL"), { code: "EINVAL" });
        },
      });
    } finally {
      db.close();
      spy.mockRestore();
    }
    expect(lines.some((l) => /fsync du dossier.*EINVAL/.test(l))).toBe(true);
  });

  it("marqueur « échec non rattrapé » retiré seulement après version ET quick_check vérifiés", () => {
    const src = readFileSync(join(__dirname, "../../src/persistence/db.ts"), "utf8");
    const at = src.indexOf("rmSync(unrecoveredMarker(options.path)");
    const guard = src.slice(Math.max(0, at - 300), at);
    expect(guard).toMatch(/user_version/);
    expect(guard).toMatch(/quick_check[^\n]*=== "ok"/);
  });
});
