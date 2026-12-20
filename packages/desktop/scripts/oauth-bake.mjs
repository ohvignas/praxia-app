import { join } from "node:path";

// Helpers PURS pour baker les client IDs OAuth dans le bundle du main Electron.
//
// Le main lit `process.env.PRAXIA_GOOGLE_CLIENT_ID` / `PRAXIA_MS_CLIENT_ID` au
// runtime ; une app lancée depuis le Finder n'a aucun env → les boutons OAuth
// (Gmail/Microsoft) restent grisés (`isConfigured === false`). On inline donc ces
// deux IDs PUBLICS via le `define` esbuild. Source : env du build, sinon `.env.local`.
//
// Invariant sécurité : SEULES les deux clés ci-dessous sont jamais bakées. Le
// `PRAXIA_GOOGLE_CLIENT_SECRET` (présent dans `.env.local`) n'est PAS dans cette
// liste → jamais inliné dans un binaire distribué (le flux OAuth est PKCE, sans
// secret de toute façon).
export const OAUTH_PUBLIC_ID_KEYS = ["PRAXIA_GOOGLE_CLIENT_ID", "PRAXIA_MS_CLIENT_ID"];

// L'app desktop fait le flux OAuth LOOPBACK → il lui faut un client de type
// « Application de bureau », distinct du client « Application Web » utilisé par le
// serveur/portail. Pour éviter de baker par erreur le client Web dans le binaire,
// chaque clé bakée préfère sa variante DESKTOP si elle est définie. Le serveur
// (process séparé) continue de lire PRAXIA_GOOGLE_CLIENT_ID / PRAXIA_MS_CLIENT_ID.
const DESKTOP_OVERRIDE = {
  PRAXIA_GOOGLE_CLIENT_ID: "PRAXIA_GOOGLE_DESKTOP_CLIENT_ID",
  PRAXIA_MS_CLIENT_ID: "PRAXIA_MS_DESKTOP_CLIENT_ID",
};

/**
 * Lit le contenu de `.env.local`. Ce fichier porte les secrets → il est
 * gitignored, donc ABSENT des worktrees git : un build lancé depuis
 * `.claude/worktrees/<x>` ne le trouve pas à sa racine et shippe des boutons
 * OAuth grisés (régression vécue le 2026-06-22). On essaie donc d'abord la
 * racine fournie, puis — à défaut — la racine du worktree principal git (où le
 * `.env.local` réel vit). Deps injectables pour les tests :
 *   - `readText(path)` : retourne le contenu, ou lève si absent.
 *   - `gitMainRoot()`  : racine du worktree principal git, ou undefined.
 */
export function readEnvLocalContent(repoRoot, { readText, gitMainRoot }) {
  try {
    return readText(join(repoRoot, ".env.local"));
  } catch {
    /* pas de .env.local à la racine fournie → tente le repo principal git */
  }
  const mainRoot = gitMainRoot?.();
  if (mainRoot && mainRoot !== repoRoot) {
    try {
      return readText(join(mainRoot, ".env.local"));
    } catch {
      /* absent là aussi → env du build seul */
    }
  }
  return "";
}

/** Parse un contenu `.env.local` en map clé→valeur (ignore commentaires/lignes vides). */
export function parseEnvLocal(content) {
  const out = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq);
    const raw = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    out[key] = raw;
  }
  return out;
}

/**
 * Valeur d'un ID à baker. Pour chaque source candidate (d'abord la variante
 * DESKTOP si elle existe, puis la clé elle-même) : priorité à l'env du build,
 * sinon `.env.local`. Sinon undefined.
 */
export function resolveOauthId(key, env, fileEnv) {
  const candidates = DESKTOP_OVERRIDE[key] ? [DESKTOP_OVERRIDE[key], key] : [key];
  for (const candidate of candidates) {
    if (env[candidate] && env[candidate].length > 0) return env[candidate];
    if (fileEnv[candidate] && fileEnv[candidate].length > 0) return fileEnv[candidate];
  }
  return undefined;
}

/**
 * Construit les `define` esbuild pour les IDs publics présents. Clé absente →
 * pas de define → le bundle garde sa lecture runtime de `process.env` (dev +
 * lancement avec env explicite restent fonctionnels). Retourne aussi la liste des
 * clés bakées pour le log.
 */
export function buildOauthDefines(env, fileEnv) {
  const defines = {};
  const baked = [];
  for (const key of OAUTH_PUBLIC_ID_KEYS) {
    const value = resolveOauthId(key, env, fileEnv);
    if (value) {
      defines[`process.env.${key}`] = JSON.stringify(value);
      baked.push(key);
    }
  }
  return { defines, baked };
}

/**
 * `define` esbuild TOUJOURS posé : l'objet des IDs publics bakés (vide si aucun). Le principal empaqueté ne lit que
 * cet objet, jamais l'environnement du lancement (un identifiant injecté changerait le compte destinataire des
 * jetons). Identifiant global, pas `process.env.*` : sans define, il ne retombe pas sur l'environnement.
 */
export function buildBakedOauthGlobal(env, fileEnv) {
  const baked = {};
  for (const key of OAUTH_PUBLIC_ID_KEYS) {
    const value = resolveOauthId(key, env, fileEnv);
    if (value) baked[key] = value;
  }
  return { __PRAXIA_BAKED_OAUTH__: JSON.stringify(baked) };
}
