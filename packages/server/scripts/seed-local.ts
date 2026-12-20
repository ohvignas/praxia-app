/**
 * Seed local — insère de VRAIES données dans la base SQLCipher `praxia.db` via le
 * schéma réel, pour tester l'app desktop avec des données réalistes sans mock.
 *
 * Les lignes sont marquées `is_seed = 1` (effaçables via `reset`). Elles sont lues
 * par l'app exactement comme des données utilisateur (mêmes stores, même SQL) — ce
 * n'est PAS un mock servi au runtime, c'est de la donnée persistée réelle.
 *
 * Usage (chargé par pnpm dev:full) :
 *   PRAXIA_DB_KEY=<hex32> PRAXIA_DATA_DIR=<dir> tsx scripts/seed-local.ts        # seed (idempotent)
 *   PRAXIA_DB_KEY=<hex32> PRAXIA_DATA_DIR=<dir> tsx scripts/seed-local.ts reset   # efface le seed
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { openPraxiaDb } from "../src/persistence/db.js";
import { CabinetStore } from "../src/persistence/cabinet-store.js";

/** Cabinet figé attendu par l'identité desktop (auth/desktop-token.ts). */
export const SEED_CABINET_ID = "cab-1";
/** userId de l'identité desktop (created_by_id des dossiers seed). */
const SEED_USER_ID = 42;

interface SeedClient {
  id: string;
  name: string;
  contact: string | null;
}
interface SeedCase {
  id: string;
  client_id: string;
  reference: string;
  client_name: string;
  matter: string;
  sensitivity: "low" | "medium" | "high" | "max";
  jurisdiction_id: "FR" | "CA-FED" | "CA-QC" | "US-FED" | "US-CA" | "US-NY";
}

const SEED_CLIENTS: SeedClient[] = [
  { id: "seed-client-bernard", name: "Société Bernard SARL", contact: "contact@bernard-sarl.fr" },
  { id: "seed-client-lefevre", name: "M. et Mme Lefèvre", contact: "famille.lefevre@email.fr" },
  { id: "seed-client-tilleuls", name: "SCI Les Tilleuls", contact: "gestion@sci-tilleuls.fr" },
];

interface SeedMember {
  id: string;
  name: string;
  email: string;
  role: "admin" | "lawyer" | "assistant";
  seat_status: "active" | "invited" | "suspended";
}

const SEED_MEMBERS: SeedMember[] = [
  { id: "seed-member-dupont", name: "Hélène Dupont", email: "helene.dupont@cabinet-dupont.fr", role: "admin", seat_status: "active" },
  { id: "seed-member-martin", name: "Julien Martin", email: "julien.martin@cabinet-dupont.fr", role: "lawyer", seat_status: "active" },
  { id: "seed-member-rey", name: "Sophie Rey", email: "sophie.rey@cabinet-dupont.fr", role: "assistant", seat_status: "invited" },
];

const SEED_CASES: SeedCase[] = [
  { id: "seed-case-0147", client_id: "seed-client-bernard", reference: "2024/0147", client_name: "Société Bernard SARL", matter: "Rupture de contrat commercial", sensitivity: "high", jurisdiction_id: "FR" },
  { id: "seed-case-0152", client_id: "seed-client-bernard", reference: "2024/0152", client_name: "Société Bernard SARL", matter: "Recouvrement de créances", sensitivity: "medium", jurisdiction_id: "FR" },
  { id: "seed-case-0163", client_id: "seed-client-lefevre", reference: "2024/0163", client_name: "M. et Mme Lefèvre", matter: "Litige de voisinage — servitude", sensitivity: "low", jurisdiction_id: "FR" },
  { id: "seed-case-0171", client_id: "seed-client-lefevre", reference: "2024/0171", client_name: "M. et Mme Lefèvre", matter: "Succession et partage", sensitivity: "high", jurisdiction_id: "FR" },
  { id: "seed-case-0184", client_id: "seed-client-tilleuls", reference: "2024/0184", client_name: "SCI Les Tilleuls", matter: "Bail commercial — révision de loyer", sensitivity: "medium", jurisdiction_id: "FR" },
  { id: "seed-case-0190", client_id: "seed-client-tilleuls", reference: "2024/0190", client_name: "SCI Les Tilleuls", matter: "Contentieux fiscal immobilier", sensitivity: "max", jurisdiction_id: "FR" },
];

interface SeedTask {
  id: string;
  case_id: string;
  title: string;
}

interface SeedDeadline {
  id: string;
  case_id: string;
  label: string;
  due_date: string;
}

const SEED_TASKS: SeedTask[] = [
  { id: "seed-task-0190-a", case_id: "seed-case-0190", title: "Préparer les conclusions en réponse" },
  { id: "seed-task-0190-b", case_id: "seed-case-0190", title: "Relire les pièces fiscales reçues" },
];

const SEED_DEADLINES: SeedDeadline[] = [
  { id: "seed-deadline-0190-a", case_id: "seed-case-0190", label: "Audience de mise en état", due_date: "2026-07-10" },
];

/** True si le seed a déjà été appliqué (cabinet cab-1 présent). */
/** Insère le jeu de données seed (idempotent). Retourne le nombre de dossiers insérés. */
export function seedLocal(db: DatabaseType): { cabinetId: string; clients: number; cases: number } {
  // Le cabinet/identité est TOUJOURS amorcé (l'app en a besoin). Les faux DOSSIERS
  // de démo ne sont insérés que si PRAXIA_SEED_DEMO=1 → base "vide" par défaut.
  const demo = process.env.PRAXIA_SEED_DEMO === "1";
  const now = new Date().toISOString();
  const cabinets = new CabinetStore(db);
  const hasCabinet = Boolean(db.prepare("SELECT 1 FROM cabinet WHERE id = ?").get(SEED_CABINET_ID));
  const hasDemo = Boolean(db.prepare("SELECT 1 FROM case_file WHERE is_seed = 1 LIMIT 1").get());

  const tx = db.transaction(() => {
    if (!hasCabinet) {
      cabinets.create({ id: SEED_CABINET_ID, name: "Cabinet Dupont & Associés", jurisdiction_id: "FR", is_seed: true });
    }

    if (!demo || hasDemo) return; // pas de dossiers de démo → on s'arrête au cabinet.

    // ids déterministes pour idempotence → INSERT direct (les stores génèrent un UUID).
    const insertClient = db.prepare(
      "INSERT INTO client (id, cabinet_id, name, contact, is_seed, created_at) VALUES (?,?,?,?,1,?)",
    );
    for (const c of SEED_CLIENTS) {
      insertClient.run(c.id, SEED_CABINET_ID, c.name, c.contact, now);
    }

    const insertAgent = db.prepare(
      "INSERT INTO agent_def (id, cabinet_id, name, description, system_prompt, model, is_seed, created_at) VALUES (?,?,?,?,?,?,1,?)",
    );
    const seedAgents: Array<{ id: string; name: string; description: string; prompt: string }> = [
      {
        id: "seed-agent-sentinelle",
        name: "Sentinelle",
        description: "Veille jurisprudentielle quotidienne",
        prompt: "Tu es Sentinelle, un agent de veille juridique. Tu signales la jurisprudence récente pertinente pour les dossiers du cabinet, en citant tes sources.",
      },
      {
        id: "seed-agent-redacteur",
        name: "Rédacteur",
        description: "Aide à la rédaction de conclusions et de contrats",
        prompt: "Tu es Rédacteur, un agent d'aide à la rédaction juridique. Tu proposes des trames de conclusions et de contrats à partir des pièces du dossier, sans inventer de faits.",
      },
    ];
    for (const a of seedAgents) {
      insertAgent.run(a.id, SEED_CABINET_ID, a.name, a.description, a.prompt, "praxia-local", now);
    }

    const insertMessage = db.prepare(
      "INSERT INTO message (id, cabinet_id, author_name, body, case_id, read, is_seed, created_at) VALUES (?,?,?,?,?,0,1,?)",
    );
    const seedMessages: Array<{ id: string; author: string; body: string; case_id: string | null }> = [
      { id: "seed-msg-1", author: "Hélène Dupont", body: "Pensez à préparer les conclusions du dossier SCI Les Tilleuls pour vendredi.", case_id: "seed-case-0190" },
      { id: "seed-msg-2", author: "Julien Martin", body: "Le client Bernard a renvoyé les pièces manquantes, je les indexe.", case_id: "seed-case-0147" },
      { id: "seed-msg-3", author: "Sophie Rey", body: "Rappel : audience de mise en état la semaine prochaine.", case_id: null },
    ];
    for (const m of seedMessages) {
      insertMessage.run(m.id, SEED_CABINET_ID, m.author, m.body, m.case_id, now);
    }

    const insertMember = db.prepare(
      "INSERT INTO member (id, cabinet_id, name, email, role, seat_status, is_seed, created_at) VALUES (?,?,?,?,?,?,1,?)",
    );
    for (const m of SEED_MEMBERS) {
      insertMember.run(m.id, SEED_CABINET_ID, m.name, m.email, m.role, m.seat_status, now);
    }

    const insertCase = db.prepare(
      `INSERT INTO case_file
         (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, jurisdiction_id, created_by_id, is_seed, created_at)
       VALUES (@id, @cabinet_id, @client_id, @reference, @client_name, @matter, @sensitivity, @jurisdiction_id, @created_by_id, 1, @created_at)`,
    );
    for (const k of SEED_CASES) {
      insertCase.run({
        id: k.id,
        cabinet_id: SEED_CABINET_ID,
        client_id: k.client_id,
        reference: k.reference,
        client_name: k.client_name,
        matter: k.matter,
        sensitivity: k.sensitivity,
        jurisdiction_id: k.jurisdiction_id,
        created_by_id: SEED_USER_ID,
        created_at: now,
      });
    }

    const insertTask = db.prepare(
      "INSERT INTO case_task (id, cabinet_id, case_id, title, done, is_seed, created_at) VALUES (?,?,?,?,0,1,?)",
    );
    for (const t of SEED_TASKS) {
      insertTask.run(t.id, SEED_CABINET_ID, t.case_id, t.title, now);
    }

    const insertDeadline = db.prepare(
      "INSERT INTO case_deadline (id, cabinet_id, case_id, label, due_date, is_seed, created_at) VALUES (?,?,?,?,?,1,?)",
    );
    for (const d of SEED_DEADLINES) {
      insertDeadline.run(d.id, SEED_CABINET_ID, d.case_id, d.label, d.due_date, now);
    }
  });
  tx();

  // Compte réel en base (et non la taille des constantes) : la base "sans démo"
  // doit reporter 0 dossier, pas 6 — sinon le log ment et masque une base vide.
  const countOf = (table: "client" | "case_file"): number =>
    (db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE cabinet_id = ?`).get(SEED_CABINET_ID) as { n: number }).n;

  return { cabinetId: SEED_CABINET_ID, clients: countOf("client"), cases: countOf("case_file") };
}

/** Efface toutes les lignes seed (is_seed = 1). */
export function resetSeed(db: DatabaseType): void {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM case_task WHERE is_seed = 1").run();
    db.prepare("DELETE FROM case_deadline WHERE is_seed = 1").run();
    db.prepare("DELETE FROM case_file WHERE is_seed = 1").run();
    db.prepare("DELETE FROM message WHERE is_seed = 1").run();
    db.prepare("DELETE FROM agent_def WHERE is_seed = 1").run();
    db.prepare("DELETE FROM member WHERE is_seed = 1").run();
    db.prepare("DELETE FROM client WHERE is_seed = 1").run();
    db.prepare("DELETE FROM cabinet WHERE is_seed = 1").run();
  });
  tx();
}

/**
 * Charge `.env.local` (généré par dev:full) dans process.env pour les clés absentes,
 * afin que `pnpm seed:local` / `seed:reset` fonctionnent seuls — sans ça, lancés hors
 * de dev:full, ils plantent sur "PRAXIA_DB_KEY is required" (les vars ne sont injectées
 * que par dev-local.mjs). Les valeurs déjà présentes dans l'environnement priment.
 */
function loadEnvLocal(): void {
  const here = dirname(fileURLToPath(import.meta.url)); // packages/server/scripts
  const envPath = join(here, "..", "..", "..", ".env.local"); // racine du repo
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const [, key, value] = m;
    if (key && process.env[key] === undefined) process.env[key] = value ?? "";
  }
}

/** Ouvre la base depuis l'environnement (PRAXIA_DB_KEY + PRAXIA_DATA_DIR). */
function openFromEnv(env: NodeJS.ProcessEnv): DatabaseType {
  const keyHex = env.PRAXIA_DB_KEY?.trim();
  const dataDir = env.PRAXIA_DATA_DIR?.trim();
  if (!keyHex) throw new Error("PRAXIA_DB_KEY is required to seed the local database.");
  if (!dataDir) throw new Error("PRAXIA_DATA_DIR is required to seed the local database.");
  return openPraxiaDb({ path: join(dataDir, "praxia.db"), key: Buffer.from(keyHex, "hex") });
}

// Entrée CLI : `tsx scripts/seed-local.ts [reset]`.
if (import.meta.url === `file://${process.argv[1]}`) {
  loadEnvLocal();
  const db = openFromEnv(process.env);
  if (process.argv[2] === "reset") {
    resetSeed(db);
    process.stdout.write("[seed] reset done (is_seed rows removed)\n");
  } else {
    const r = seedLocal(db);
    process.stdout.write(`[seed] cabinet=${r.cabinetId} clients=${r.clients} cases=${r.cases}\n`);
  }
  db.close();
}
