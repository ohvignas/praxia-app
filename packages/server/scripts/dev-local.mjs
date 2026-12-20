// Bootstrap "dev:full" — un seul point d'entrée pour tester l'app avec de VRAIES
// données locales, sans mock :
//   1. génère/charge .env.local (clés stables, gitignored)
//   2. seed la base SQLCipher réelle (idempotent)
//   3. lance le backend réel (port 3001) + le renderer Vite (port 5173)
//
// L'app lit la vraie base ; aucune fixture servie au runtime.
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import os from "node:os";
import { childEnvFor, importGrantToken, persistedEnv, realDataDirRefusal, seedValue } from "./dev-local-env.mjs";

const here = dirname(fileURLToPath(import.meta.url)); // packages/server/scripts
const repoRoot = join(here, "..", "..", ".."); // -> racine du repo
const serverDir = join(here, ".."); // packages/server
const desktopDir = join(repoRoot, "packages", "desktop");
const envPath = join(repoRoot, ".env.local");
const dataDir = join(repoRoot, ".praxia-dev-data");

function parseEnv(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

// Palier dev calqué sur le catalogue desktop (ollama-model-catalog.ts) :
// < 24 Go de RAM → e2b (e4b = 9,6 Go en RAM unifiée → swap sur 16 Go).
const ramGb = os.totalmem() / 1024 ** 3;
const defaultChatModel = ramGb >= 24 ? "gemma4:e4b" : "gemma4:e2b";

function ensureEnv() {
  const existing = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : {};
  // Fichier existant > environnement (.env.local neuf d'un conteneur) > valeur générée : voir seedValue.
  const seed = (key, fallback) => seedValue(existing, process.env, key, fallback);
  const bridge = seed("PRAXIA_BRIDGE_TOKEN", randomBytes(24).toString("hex")); // 48 chars ≥ 32
  // Migration douce : un .env.local hérité portant l'ANCIEN défaut e4b sur une
  // machine < 24 Go est corrigé (c'était le défaut forcé, pas un choix utilisateur).
  const inheritedChatModel = existing.OLLAMA_CHAT_MODEL;
  const chatModel =
    inheritedChatModel && !(inheritedChatModel === "gemma4:e4b" && ramGb < 24)
      ? inheritedChatModel
      : defaultChatModel;
  const env = {
    PRAXIA_DB_KEY: seed("PRAXIA_DB_KEY", randomBytes(32).toString("hex")),
    PRAXIA_BRIDGE_TOKEN: bridge,
    PRAXIA_DATA_DIR: seed("PRAXIA_DATA_DIR", dataDir),
    PRAXIA_LEGAL_JURISDICTION: seed("PRAXIA_LEGAL_JURISDICTION", "FR"),
    // IA 100 % locale via Ollama (chat + embeddings) + RAG vectoriel local.
    OLLAMA_BASE_URL: seed("OLLAMA_BASE_URL", "http://127.0.0.1:11434"),
    OLLAMA_CHAT_MODEL: chatModel,
    // Modèle de chat distant OpenAI-compatible (TEST uniquement, ex. OpenRouter) : vide = 100 % local.
    // Préservés s'ils existent ; PRAXIA_AGENT_MODEL garde alors l'id distant choisi à la main.
    PRAXIA_AGENT_BASE_URL: existing.PRAXIA_AGENT_BASE_URL || "",
    PRAXIA_AGENT_API_KEY: existing.PRAXIA_AGENT_API_KEY || "",
    PRAXIA_AGENT_NUM_CTX: existing.PRAXIA_AGENT_NUM_CTX || "",
    PRAXIA_AGENT_MODEL: existing.PRAXIA_AGENT_BASE_URL ? existing.PRAXIA_AGENT_MODEL || chatModel : chatModel,
    OLLAMA_EMBED_MODEL: seed("OLLAMA_EMBED_MODEL", "bge-m3"),
    PRAXIA_CASE_VECTOR_SEARCH: existing.PRAXIA_CASE_VECTOR_SEARCH || "bge-m3",
    // Autorise l'émission de grants d'import : jeton propre, jamais le bearer public de l'interface (importGrantToken).
    PRAXIA_IMPORT_GRANT_TOKEN: importGrantToken(existing, bridge, () => randomBytes(24).toString("hex")),
    // OAuth email (id publics, pas des secrets) — préservés s'ils existent déjà dans .env.local.
    PRAXIA_MS_CLIENT_ID: existing.PRAXIA_MS_CLIENT_ID || process.env.PRAXIA_MS_CLIENT_ID || "",
    PRAXIA_GOOGLE_CLIENT_ID: existing.PRAXIA_GOOGLE_CLIENT_ID || process.env.PRAXIA_GOOGLE_CLIENT_ID || "",
    PRAXIA_GOOGLE_CLIENT_SECRET: seed("PRAXIA_GOOGLE_CLIENT_SECRET", ""),
    // Recherche web (Perplexity) — secret, préservé s'il existe déjà (vide = recherche web « non configurée »).
    PERPLEXITY_API_KEY: seed("PERPLEXITY_API_KEY", ""),
    VITE_API_BASE_URL: existing.VITE_API_BASE_URL || "http://localhost:3001",
    VITE_API_BEARER: existing.VITE_API_BEARER || bridge, // renderer doit envoyer le même bearer
  };
  // Refus éventuel (autre base, autre clé, modèle distant incomplet, vraies données de l'app) AVANT d'écrire quoi que ce soit.
  const childEnv = childEnvFor(env, process.env);
  const realDataRefusal = realDataDirRefusal(env.PRAXIA_DATA_DIR, os.homedir());
  if (realDataRefusal !== null) throw new Error(realDataRefusal);
  const body =
    "# Généré par dev-local.mjs — NE PAS COMMITER (gitignored). Données de test locales.\n" +
    Object.entries(persistedEnv(env, existing, process.env))
      .map(([k, v]) => `${k}=${v}`)
      .join("\n") +
    "\n";
  writeFileSync(envPath, body, { mode: 0o600 });
  chmodSync(envPath, 0o600); // un fichier existant garde sinon son ancien mode
  mkdirSync(env.PRAXIA_DATA_DIR, { recursive: true });
  return childEnv;
}

/** Résout un binaire (tsx/vite) parmi les node_modules/.bin candidats (pnpm). */
function bin(name) {
  const candidates = [
    join(repoRoot, "node_modules", ".bin", name),
    join(serverDir, "node_modules", ".bin", name),
    join(desktopDir, "node_modules", ".bin", name),
  ];
  return candidates.find((p) => existsSync(p)) || name; // fallback PATH
}

function run(cmd, args, opts) {
  return spawn(cmd, args, { stdio: "inherit", shell: process.platform === "win32", ...opts });
}

async function main() {
  const childEnv = ensureEnv();
  // Démo activée par défaut → `pnpm dev:full` montre des dossiers/clients réels
  // seedés (objectif : démo locale non vide). Override : `PRAXIA_SEED_DEMO=0 pnpm dev:full`.
  if (childEnv.PRAXIA_SEED_DEMO === undefined) childEnv.PRAXIA_SEED_DEMO = "1";

  // 1) Bootstrap (idempotent) — bloquant. Crée toujours le cabinet/identité dont
  //    l'app a besoin ; les DOSSIERS de démo sont insérés sauf PRAXIA_SEED_DEMO=0.
  console.log(
    childEnv.PRAXIA_SEED_DEMO === "1"
      ? "[dev:full] bootstrap + dossiers de démo (PRAXIA_SEED_DEMO=1)…"
      : "[dev:full] bootstrap cabinet (base sans dossier de démo)…",
  );
  await new Promise((resolve, reject) => {
    const p = run(bin("tsx"), ["scripts/seed-local.ts"], { cwd: serverDir, env: childEnv });
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`seed exited ${code}`))));
    p.on("error", reject);
  });

  // 2) Backend réel + 3) renderer Vite, en parallèle.
  console.log("[dev:full] starting backend (:3001) + renderer (:5173)…");
  const server = run(bin("tsx"), ["watch", "src/dev-server.ts"], { cwd: serverDir, env: childEnv });
  const vite = run(bin("vite"), ["--port", "5173"], { cwd: desktopDir, env: childEnv });

  const shutdown = () => {
    server.kill("SIGTERM");
    vite.kill("SIGTERM");
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  server.on("exit", (c) => console.log(`[dev:full] backend exited ${c}`));
  vite.on("exit", (c) => console.log(`[dev:full] renderer exited ${c}`));
}

main().catch((err) => {
  console.error("[dev:full] fatal:", err.message);
  process.exit(1);
});
