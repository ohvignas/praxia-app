// Mode sonde : la sonde de sortie (`scripts/release/lib-smoke.sh`, appelée par `ship-mac.sh`) lance l'app SIGNÉE de
// production sur un dossier de données jetable, pour vérifier qu'elle démarre et affiche son écran, sans jamais toucher
// au vrai profil. Un build de production refuse `PRAXIA_DEV_USER_DATA_DIR` (#607) ; ce drapeau-ci est accepté partout,
// mais seulement pour un dossier qui ne peut pas être un vrai profil : chemin absolu et réel (aucun lien, aucun « .. »),
// strictement sous un dossier temporaire fixé par le SYSTÈME, ni égal, ni parent, ni enfant du vrai profil ou du
// dataRoot que désigne son storage.json, et vide ; lui et ses parents jusqu'à la racine temporaire (exclue) doivent
// appartenir à l'utilisateur courant et n'être inscriptibles par personne d'autre. Chemins comparés en Unicode NFC.
// Tout autre cas : refus et arrêt, jamais de repli.
//
// Racine temporaire (relecture B1) : jamais `os.tmpdir()` ni `TMPDIR`, que l'appelant choisit. On prend
//   1. `confstr(_CS_DARWIN_USER_TEMP_DIR)` via `/usr/bin/getconf DARWIN_USER_TEMP_DIR` (chemin absolu, environnement
//      VIDE) : `/private/var/folders/…/T`, calculé par le système depuis l'uid ;
//   2. `/private/tmp`, fixe.
// Si getconf échoue, seule `/private/tmp` reste (repli fermé : un dossier sous /var/folders est alors refusé) ; une
// racine introuvable est ignorée ; aucune racine : refus.
// Vrai profil : calculé depuis le home du SYSTÈME (`os.userInfo().homedir`, getpwuid), jamais `HOME` que la sonde
// remplace : `<home>/Library/Application Support/{@praxia/desktop, Praxia, com.illith.praxia}` (nom réel du userData
// d'Electron pour `@praxia/desktop`, et les variantes que nettoie `uninstall-local-praxia.sh`). Le `storage.json` de
// chacun est lu en LECTURE SEULE (rien n'est créé) : absent = pas de dataRoot ; illisible ou mal formé = refus fermé.
// Comparaison insensible à la casse (APFS) sur chemins résolus, doublée d'une comparaison par identité (inode).
//
// En mode sonde, `main.ts` : déplace userData/sessionData/crashDumps avant tout `getPath`, le verrou d'instance et
// Crashpad ; verrouille la garde de safeStorage (safe-storage-guard.ts : aucun appel, donc aucune lecture du vrai
// Trousseau) et pose `use-mock-keychain` pour le reste de Chromium (posé, pas prouvé : relire le drapeau ne prouve
// rien ; preuve sur un compte macOS de test, docs/TO-TEST-ON-REBUILD.md) ; ne lit aucun
// `storage.json` pour s'en servir, ne démarre ni moteur, ni base, ni Ollama, ni Touch ID ; coupe mise à jour
// automatique, licence, compte, notes de version, Praxia Link et coffre ; affiche une pastille « Sonde » ; écrit la
// trace `probe-ready` (jeton fixe, jeton de l'exécution, état du Trousseau factice) une fois le vrai écran chargé.
import { execFileSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import { DEV_DATA_DIR_ENV, DEV_USE_REAL_DATA_ENV, overlaps } from "./dev-data-profile";

export const PROBE_FLAG = "--praxia-probe-user-data";
/** Jeton aléatoire de l'exécution, donné par la sonde, recopié dans `probe-ready` (une trace ancienne ne compte pas). */
export const PROBE_NONCE_FLAG = "--praxia-probe-nonce";
/** Jeton cherché par la sonde dans `app.asar` : un binaire qui ne le contient pas ne connaît pas le drapeau. */
export const PROBE_FLAG_TOKEN = "praxia-probe-user-data/v1";
/** Trace écrite dans le dossier de sonde une fois le vrai écran chargé (preuve positive lue par la sonde). */
export const PROBE_READY_FILE = "probe-ready";
/** Noms possibles du dossier userData réel sous `~/Library/Application Support` (« Electron » : app sans nom). */
export const REAL_PROFILE_NAMES = ["@praxia/desktop", "Praxia", "com.illith.praxia", "Electron"] as const;

export type ProbeMode =
  | { kind: "none" }
  | { kind: "probe"; dir: string; nonce: string }
  | { kind: "refused"; reason: string };

export interface ProbeModeInput {
  argv: readonly string[];
  env: NodeJS.ProcessEnv;
  /** Racines temporaires fixées par le système (cf. `systemTempRoots`). Appelé seulement si le drapeau est donné. */
  systemTmpRoots: () => readonly string[];
  /** Home du système (`os.userInfo().homedir`), jamais `HOME`. Appelé seulement si le drapeau est donné. */
  homedir: () => string;
  /** Lit un `storage.json` sans rien créer : `null` s'il n'existe pas, exception s'il est illisible. */
  readStorageJson: (file: string) => string | null;
  /** Utilisateur courant (`process.getuid()`) : propriétaire exigé du dossier de sonde et de ses parents. */
  uid: () => number;
}

/** Contenu de la trace `probe-ready`, relu et comparé par la sonde. */
export function probeReadyText(nonce: string, mockKeychain: boolean): string {
  return `${PROBE_FLAG_TOKEN}\nnonce=${nonce}\nmock-keychain=${mockKeychain ? 1 : 0}\n`;
}

function getconfUserTempDir(): string {
  return execFileSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], {
    env: {},
    encoding: "utf8",
    timeout: 2000,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

/**
 * Racines temporaires du système, indépendantes de l'environnement (cf. en-tête). `getconf` est remplaçable (tests) :
 * en échec, ou s'il rend un chemin relatif, vide ou introuvable, seule `/private/tmp` reste (repli fermé).
 */
export function systemTempRoots(getconf: () => string = getconfUserTempDir): string[] {
  const roots = ["/private/tmp"];
  try {
    const out = getconf().trim();
    if (path.isAbsolute(out)) roots.unshift(realpathSync(out));
  } catch {
    // repli fermé : /private/tmp seule
  }
  return roots;
}

/** Lecteur par défaut : lecture seule ; absent (ENOENT/ENOTDIR) → null ; toute autre erreur remonte. */
export function readStorageJsonFile(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw e;
  }
}

// Chemin réel ; pour un chemin pas encore créé, résout son plus proche parent existant.
function realish(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    const parent = path.dirname(p);
    return parent === p ? p : path.join(realish(parent), path.basename(p));
  }
}

// Forme de comparaison : Unicode NFC (APFS accepte « é » composé ou décomposé pour le même nom) puis minuscules.
function fold(p: string): string {
  return p.normalize("NFC").toLowerCase();
}

function insideFold(child: string, parent: string): boolean {
  const rel = path.relative(fold(parent), fold(child));
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

/** `dir` (résolu) est-il `p`, l'un de ses parents ou l'un de ses enfants ? Casse ignorée, identité comparée aussi. */
function sameOrNested(dir: string, p: string): boolean {
  const rp = realish(path.resolve(p));
  return insideFold(dir, rp) || insideFold(rp, dir) || overlaps(dir, rp);
}

export function resolveProbeMode(o: ProbeModeInput): ProbeMode {
  const refuse = (reason: string): ProbeMode => ({ kind: "refused", reason: `${PROBE_FLAG} : ${reason}` });
  const args = o.argv.filter((a) => a === PROBE_FLAG || a.startsWith(`${PROBE_FLAG}=`));
  if (args.length === 0) return { kind: "none" };
  if (args.length > 1) return refuse("à donner une seule fois");
  const value = (args[0] ?? "").slice(PROBE_FLAG.length + 1);
  if (value === "") return refuse(`valeur attendue (${PROBE_FLAG}=<dossier>)`);
  const nonces = o.argv.filter((a) => a === PROBE_NONCE_FLAG || a.startsWith(`${PROBE_NONCE_FLAG}=`));
  const nonce = nonces.length === 1 ? (nonces[0] ?? "").slice(PROBE_NONCE_FLAG.length + 1) : "";
  if (!/^[0-9a-f]{32,64}$/.test(nonce)) {
    return refuse(`jeton de l'exécution attendu, une seule fois (${PROBE_NONCE_FLAG}=<32 à 64 caractères hexadécimaux>)`);
  }
  for (const name of [DEV_DATA_DIR_ENV, DEV_USE_REAL_DATA_ENV]) {
    if ((o.env[name] ?? "") !== "") return refuse(`incompatible avec ${name}`);
  }
  if (!path.isAbsolute(value)) return refuse("chemin absolu attendu");
  let real: string;
  try {
    real = realpathSync(value);
  } catch {
    return refuse(`dossier introuvable (${value})`);
  }
  if (real !== value) return refuse(`chemin réel attendu, sans lien ni « .. » ni barre finale (réel : ${real})`);
  if (!lstatSync(real).isDirectory()) return refuse(`pas un dossier (${value})`);

  const roots: string[] = [];
  for (const r of o.systemTmpRoots()) {
    try {
      roots.push(realpathSync(r));
    } catch {
      // racine introuvable : ignorée
    }
  }
  const root = roots.find((r) => fold(real).startsWith(fold(r) + path.sep));
  if (root === undefined) {
    return refuse(`dossier attendu sous le dossier temporaire du système (${roots.join(", ") || "aucun trouvé"})`);
  }
  // Le dossier et chacun de ses parents jusqu'à la racine (exclue : /private/tmp est 1777 et à root) : à soi, et
  // inscriptible par personne d'autre. Sinon un autre compte pourrait le remplacer entre le contrôle et l'usage.
  const uid = o.uid();
  for (let cur = real; fold(cur) !== fold(root); cur = path.dirname(cur)) {
    if (path.dirname(cur) === cur) return refuse(`racine temporaire introuvable en remontant depuis ${real}`);
    const st = lstatSync(cur);
    if (st.uid !== uid) {
      return refuse(`le dossier et ses parents doivent appartenir à l'utilisateur courant (${cur} : propriétaire ${st.uid})`);
    }
    if ((st.mode & 0o022) !== 0) return refuse(`dossier ou parent inscriptible par d'autres (${cur})`);
  }

  const home = o.homedir();
  if (home === "" || !path.isAbsolute(home)) return refuse("home du système introuvable : impossible de situer le vrai profil");
  for (const name of REAL_PROFILE_NAMES) {
    const profile = path.join(home, "Library", "Application Support", name);
    if (sameOrNested(real, profile)) {
      return refuse(`le dossier ne doit ni être, ni contenir, ni se trouver dans le vrai profil (${profile})`);
    }
    const storageFile = path.join(profile, "storage.json");
    let text: string | null;
    let dataRoot: unknown;
    try {
      text = o.readStorageJson(storageFile);
      dataRoot = text === null ? undefined : (JSON.parse(text) as { dataRoot?: unknown } | null)?.dataRoot;
    } catch {
      return refuse(`storage.json du vrai profil illisible (${storageFile}) : impossible de savoir quelles données protéger`);
    }
    if (dataRoot === undefined || dataRoot === null) continue;
    if (typeof dataRoot !== "string" || !path.isAbsolute(dataRoot)) {
      return refuse(`storage.json du vrai profil : dataRoot inattendu (${storageFile}) : impossible de le protéger`);
    }
    if (sameOrNested(real, dataRoot)) {
      return refuse(`le dossier ne doit ni être, ni contenir, ni se trouver dans le dataRoot du vrai profil (${dataRoot})`);
    }
  }

  if (readdirSync(real).length > 0) return refuse(`dossier vide attendu (${value}) : jamais un vrai profil`);
  return { kind: "probe", dir: real, nonce };
}
