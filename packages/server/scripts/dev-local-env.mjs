// Environnement des processus enfants de `dev:full` (seed, backend, renderer).
//
// .env.local fait foi. Seules les variables de la LISTE BLANCHE ci-dessous, non vides dans l'environnement, l'emportent
// sur lui : un conteneur ou un essai passe ainsi l'adresse et la clé du modèle distant (PRAXIA_AGENT_*), les jetons de
// recherche et le mode de recherche vectorielle sans les écrire sur disque.
// Jamais le dossier de données ni la clé de la base : une variable PRAXIA_DATA_DIR ou PRAXIA_DB_KEY oubliée dans un
// shell ouvrirait une autre base, ou la base avec une autre clé. Si l'environnement en porte une DIFFÉRENTE de
// .env.local, dev:full refuse de démarrer (le message nomme la variable, jamais sa valeur). Pour un .env.local neuf
// (conteneur), l'environnement fournit la valeur initiale : voir seedValue.
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";

const OVERRIDABLE = new Set([
  "PRAXIA_AGENT_BASE_URL",
  "PRAXIA_AGENT_API_KEY",
  "PRAXIA_AGENT_MODEL",
  "PRAXIA_AGENT_NUM_CTX",
  "PERPLEXITY_API_KEY",
  "PRAXIA_CASE_VECTOR_SEARCH",
]);
const PROTECTED = ["PRAXIA_DATA_DIR", "PRAXIA_DB_KEY"];
// Secrets qu'un conteneur passe par l'environnement (lus dans des fichiers secrets montés) : jamais recopiés sur disque.
const SECRETS = ["PRAXIA_DB_KEY", "PRAXIA_AGENT_API_KEY", "PERPLEXITY_API_KEY", "PRAXIA_GOOGLE_CLIENT_SECRET"];

function nonEmpty(value) {
  return typeof value === "string" && value !== "";
}

export function childEnvFor(fileEnv, processEnv) {
  for (const key of PROTECTED) {
    if (nonEmpty(processEnv[key]) && key in fileEnv && processEnv[key] !== fileEnv[key]) {
      throw new Error(
        `[dev:full] ${key} de l'environnement diffère de celle de .env.local : refus (autre base ou autre clé). ` +
          `Retirer ${key} de l'environnement, ou corriger .env.local à la main.`,
      );
    }
  }
  if (nonEmpty(processEnv.PRAXIA_AGENT_BASE_URL) && !nonEmpty(processEnv.PRAXIA_AGENT_MODEL)) {
    // Sinon l'identifiant du modèle LOCAL de .env.local partirait vers le serveur distant : échec silencieux.
    throw new Error("[dev:full] PRAXIA_AGENT_BASE_URL est posée sans PRAXIA_AGENT_MODEL : refus. Poser les deux.");
  }
  const overrides = Object.fromEntries(
    Object.keys(fileEnv)
      .filter((key) => OVERRIDABLE.has(key) && nonEmpty(processEnv[key]))
      .map((key) => [key, processEnv[key]]),
  );
  return { ...processEnv, ...fileEnv, ...overrides };
}

// Valeur écrite dans .env.local : celle du fichier existant, sinon celle de l'environnement, sinon la valeur par défaut.
// L'environnement ne sert donc qu'à remplir un .env.local neuf (conteneur) ; il ne remplace jamais une valeur écrite.
export function seedValue(existing, processEnv, key, fallback) {
  if (nonEmpty(existing[key])) return existing[key];
  if (nonEmpty(processEnv[key])) return processEnv[key];
  return fallback;
}

// Contenu écrit dans .env.local. Un secret absent du fichier et fourni par l'environnement (cas du conteneur) est
// laissé vide : il reste en mémoire pour les processus enfants (childEnvFor) et n'est jamais écrit sur disque.
// Un secret généré ici, ou déjà présent dans le fichier (poste local), reste écrit.
export function persistedEnv(env, existing, processEnv) {
  const out = { ...env };
  for (const key of SECRETS) {
    if (!nonEmpty(existing[key]) && nonEmpty(processEnv[key]) && out[key] === processEnv[key]) out[key] = "";
  }
  return out;
}

// Jeton qui autorise l'émission des grants d'import (lecture de fichiers locaux par le backend). Il ne doit JAMAIS valoir
// le jeton interface → backend (VITE_API_BEARER), servi en clair dans le JS de l'interface : une page pourrait sinon
// émettre un grant sur n'importe quel fichier (/run/secrets, .env.local) et l'importer dans une affaire.
// Seul le processus principal d'Electron émet ces grants ; en mode navigateur aucun client légitime ne connaît ce jeton.
export function importGrantToken(existing, bridge, generate) {
  const kept = existing.PRAXIA_IMPORT_GRANT_TOKEN;
  if (nonEmpty(kept) && kept !== bridge) return kept;
  const token = generate();
  if (token === bridge) throw new Error("[dev:full] jeton d'import égal au jeton de l'interface : refus");
  return token;
}

// Chemin réel ; pour un chemin pas encore créé, résout son plus proche parent existant.
function real(p) {
  const abs = path.resolve(p);
  try {
    return realpathSync(abs);
  } catch {
    const parent = path.dirname(abs);
    return parent === abs ? abs : path.join(real(parent), path.basename(abs));
  }
}

function within(child, parent) {
  const rel = path.relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

// Le mode navigateur (dev:full) ne doit jamais ouvrir les données de l'app installée : son dossier de configuration
// (~/Library/Application Support/@praxia) et le dataRoot que son storage.json désigne (ex. ~/Desktop/praxia-ia).
// Message d'erreur si `dataDir` est l'un d'eux, s'y trouve ou les contient (liens résolus) ; `null` sinon.
export function realDataDirRefusal(dataDir, home) {
  const configRoot = path.join(home, "Library", "Application Support", "@praxia");
  const protectedPaths = [configRoot];
  try {
    const root = JSON.parse(readFileSync(path.join(configRoot, "desktop", "storage.json"), "utf8")).dataRoot;
    if (typeof root === "string" && root !== "") protectedPaths.push(root);
  } catch {
    // pas d'app installée, ou storage.json illisible : seul le dossier de configuration est connu
  }
  const dir = real(dataDir);
  for (const p of protectedPaths) {
    const rp = real(p);
    if (within(dir, rp) || within(rp, dir)) {
      return (
        `[dev:full] PRAXIA_DATA_DIR recouvre les vraies données de l'app installée (${rp}) : refus. ` +
        `Utiliser un dossier de dev à part (défaut : .praxia-dev-data du dépôt).`
      );
    }
  }
  return null;
}
