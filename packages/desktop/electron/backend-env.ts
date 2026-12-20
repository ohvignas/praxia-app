// Environnement HÉRITÉ par le processus backend (spawn ELECTRON_RUN_AS_NODE).
// App empaquetée : LISTE BLANCHE. Une variable posée hors de l'app (`launchctl setenv`, profil du shell) ne doit
// jamais choisir le moteur de chat (PRAXIA_AGENT_*, OLLAMA_*), une clé, des connecteurs, une destination réseau, un
// compte OAuth, ni l'exécution de Node (NODE_OPTIONS). Tout ce dont le backend a besoin d'autre, main.ts le pose lui-même explicitement.
// Développement : environnement inchangé (le repli env PRAXIA_AGENT_* sert aux essais).

/** Variables du système transmises au backend en app empaquetée. */
export const BACKEND_INHERITED_ENV_KEYS: readonly string[] = [
  // Système : dossiers personnel et temporaire (cache des modèles ~/.praxia), langue, fuseau.
  // PATH n'est JAMAIS hérité : le backend reçoit le PATH fixe du système (systemPath ci-dessous).
  "HOME",
  "TMPDIR",
  "USER",
  "LOGNAME",
  "SHELL",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "LC_MESSAGES",
  "TZ",
  "__CF_USER_TEXT_ENCODING",
  // Chemin d'un fichier de certificats lu par Node au démarrage : les cabinets derrière un proxy d'inspection TLS en
  // ont besoin pour joindre le portail et le service juridique. Ajoute une autorité, ne change aucune destination.
  "NODE_EXTRA_CA_CERTS",
  // Restrictions seulement (coupent la recherche juridique en ligne, les outils web) : les transmettre ne peut
  // rien ouvrir ni rediriger, et le principal lit la même coupure (legalApiHealthUrl).
  // Aucune destination réseau (PRAXIA_LEGAL_API_URL…) ni compte OAuth (PRAXIA_*_CLIENT_ID/_SECRET) : le backend
  // garde l'adresse du build (DEFAULT_LEGAL_API_URL), cf. network-destinations.ts.
  "PRAXIA_LEGAL_API_DISABLED",
  "PRAXIA_DISABLE_WEB_TOOLS",
];

/** Windows seulement (cible nsis) : dossiers système, profil, temporaire, extensions exécutables, interpréteur. */
export const BACKEND_INHERITED_WIN32_ENV_KEYS: readonly string[] = [
  "SystemRoot",
  "windir",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "TEMP",
  "TMP",
  "PATHEXT",
  "ComSpec",
];

export function backendInheritedEnv(
  env: NodeJS.ProcessEnv,
  isPackaged: boolean,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  if (!isPackaged) return env;
  const next: NodeJS.ProcessEnv = {};
  const keys =
    platform === "win32" ? [...BACKEND_INHERITED_ENV_KEYS, ...BACKEND_INHERITED_WIN32_ENV_KEYS] : BACKEND_INHERITED_ENV_KEYS;
  for (const key of keys) {
    const value = env[key];
    if (value !== undefined) next[key] = value;
  }
  return next;
}

/** PATH fixe macOS (celui de launchd pour une app lancée depuis le Finder) : dossiers système protégés (SIP). */
export const MACOS_SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

/**
 * PATH FIXE de l'app empaquetée, pour le backend et pour le principal lui-même. Un PATH hérité (`launchctl setenv`)
 * choisirait quel `bash` exécute les lanceurs embarqués (`#!/usr/bin/env bash`) et quels `pdftoppm`/`tesseract`
 * tournent. Le dossier `document-tools/bin` n'y est PAS : les outils embarqués sont donnés par chemin absolu
 * (PRAXIA_*_BIN), et le lanceur `pdftotext` cherche `pdftotext` sur le PATH (il se trouverait lui-même et
 * s'exécuterait en boucle). Windows : dossiers système sous SystemRoot (valeur validée, sinon C:\Windows).
 */
export function systemPath(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string {
  if (platform !== "win32") return MACOS_SYSTEM_PATH;
  const raw = env.SystemRoot?.trim();
  const root = raw && /^[A-Za-z]:\\[^;%"]*$/.test(raw) ? raw.replace(/\\+$/, "") : "C:\\Windows";
  return [`${root}\\System32`, root, `${root}\\System32\\Wbem`].join(";");
}
