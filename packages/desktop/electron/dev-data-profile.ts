// Dossier de données d'essai : permet de lancer une version d'essai de l'app sur une COPIE des données
// (jamais sur la base de travail de l'avocat). Helpers PURS (aucun import Electron) : testables en node.
//
// Accepté seulement en développement (`!app.isPackaged`) ou dans un build d'essai NON signé marqué par
// `scripts/release/build-mac-local.sh` (`praxiaDevProfile: true` dans le package.json empaqueté). Un build
// de production qui reçoit la variable la REFUSE (l'app s'arrête avec un message) : l'ignorer en silence
// ferait croire à l'essayeur qu'il travaille sur la copie alors qu'il est sur la vraie base.

import { lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

export const DEV_DATA_DIR_ENV = "PRAXIA_DEV_USER_DATA_DIR";
/** En développement ou dans un build d'essai, ouvrir la VRAIE base exige ce choix explicite (`=1`). */
export const DEV_USE_REAL_DATA_ENV = "PRAXIA_DEV_USE_REAL_DATA";

export type DevDataProfile =
  | { kind: "default" }
  | { kind: "profile"; dir: string }
  /** Code non publié (dev ou build d'essai) sur la VRAIE base, demandé par DEV_USE_REAL_DATA_ENV=1 : signalé, restreint. */
  | { kind: "real-trial" }
  | { kind: "refused"; reason: string };

export interface DevDataProfileInput {
  env: Record<string, string | undefined>;
  /** `app.getPath("userData")` AVANT tout changement : le vrai dossier de données. */
  defaultUserData: string;
  isPackaged: boolean;
  /** `praxiaDevProfile === true` dans le package.json empaqueté (build d'essai local seulement). */
  packagedDevProfileAllowed: boolean;
}

// Chemin réel (liens symboliques résolus) ; pour un chemin pas encore créé, résout son plus proche parent existant.
function real(p: string): string {
  const abs = path.resolve(p);
  try {
    return realpathSync(abs);
  } catch {
    const parent = path.dirname(abs);
    return parent === abs ? abs : path.join(real(parent), path.basename(abs));
  }
}

function within(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

// Identité du dossier (périphérique + inode), indépendante de la casse et des liens.
function identity(p: string): string | null {
  try {
    const st = statSync(p);
    return `${st.dev}:${st.ino}`;
  } catch {
    return null;
  }
}

// Vrai si `target` est `p` ou l'un de ses parents existants, comparés par identité (APFS ignore la casse :
// « @PRAXIA » et « @praxia » sont le même dossier mais deux chaînes différentes).
function isSelfOrAncestor(target: string, p: string): boolean {
  const want = identity(target);
  if (want === null) return false;
  let cur = path.resolve(p);
  for (;;) {
    if (identity(cur) === want) return true;
    const parent = path.dirname(cur);
    if (parent === cur) return false;
    cur = parent;
  }
}

// `dir` (chemin déjà RÉSOLU) est-il le dossier protégé `p`, l'un de ses parents ou l'un de ses enfants ?
// Comparaison par chemin résolu ET par identité (casse APFS, liens), en remontant depuis les chemins résolus.
export function overlaps(dir: string, p: string): boolean {
  const rp = real(p);
  return within(dir, rp) || within(rp, dir) || isSelfOrAncestor(rp, dir) || isSelfOrAncestor(dir, rp);
}

/** Fonctions à état distant (même licence, même identifiant d'appareil) coupées dans un profil de dev. */
export type DevProfileFeature =
  | "praxia-link-host"
  | "praxia-link-client"
  | "vault-backup"
  | "vault-restore"
  | "uninstall"
  | "app-update";

const DEV_PROFILE_FEATURE_LABEL: Record<DevProfileFeature, string> = {
  "praxia-link-host": "les passerelles Praxia Link (même licence et même appareil que l'app réelle)",
  "praxia-link-client":
    "Praxia Link en poste client (aucune base locale : tout s'écrirait sur l'hôte réel du cabinet)",
  "vault-backup": "la sauvegarde au coffre en ligne (elle écraserait la vraie sauvegarde de la licence)",
  "vault-restore": "la restauration depuis le coffre en ligne (elle remplacerait la base par la sauvegarde du coffre)",
  uninstall: "la désinstallation (elle viserait l'app réelle, pas la copie)",
  "app-update": "la mise à jour automatique (elle remplacerait l'app d'essai par la version publiée)",
};

/**
 * Mode d'essai actif : copie des données (`profile`), vraie base sous du code non publié (`real-trial`), ou sonde de
 * sortie sur un dossier jetable (`probe`, drapeau `--praxia-probe-user-data`, cf. probe-mode.ts).
 */
export type DevTrialMode = "profile" | "real-trial" | "probe";

const DEV_TRIAL_REFUSAL_PREFIX: Record<DevTrialMode, string> = {
  profile: `Mode données d'essai (${DEV_DATA_DIR_ENV})`,
  "real-trial": `Build d'essai sur la vraie base (${DEV_USE_REAL_DATA_ENV}=1)`,
  probe: "Mode sonde (--praxia-probe-user-data)",
};

/** Message de refus si l'on est en mode d'essai, sinon `null`. Jamais de silence : l'appelant doit l'afficher. */
export function devProfileRefusal(
  active: boolean,
  feature: DevProfileFeature,
  mode: DevTrialMode = "profile",
): string | null {
  if (!active) return null;
  return `${DEV_TRIAL_REFUSAL_PREFIX[mode]} : ${DEV_PROFILE_FEATURE_LABEL[feature]} est désactivé.`;
}

export function resolveDevDataProfile(o: DevDataProfileInput): DevDataProfile {
  const raw = o.env[DEV_DATA_DIR_ENV];
  const refuse = (reason: string): DevDataProfile => ({ kind: "refused", reason: `${DEV_DATA_DIR_ENV} : ${reason}` });
  // Développement (app non empaquetée, `electron .`) ET build d'essai marqué (build-mac-local.sh, lancé du Dock ou
  // par `open -a`) : sans copie désignée, la vraie base s'ouvrirait avec du code non publié sans que personne l'ait
  // choisi. On exige donc soit la copie, soit DEV_USE_REAL_DATA_ENV=1, jamais les deux. Seul le build de production
  // (non marqué) garde son dossier normal sans variable.
  const wantsRealData = o.env[DEV_USE_REAL_DATA_ENV] === "1";
  if (raw === undefined || raw === "") {
    // Production (non marquée) : son dossier normal, la variable n'y change rien.
    if (o.isPackaged && !o.packagedDevProfileAllowed) return { kind: "default" };
    if (wantsRealData) return { kind: "real-trial" };
    const what = o.isPackaged ? "build d'essai (non publié) lancé sans copie désignée" : "aucune copie désignée";
    return refuse(
      `${what}. Préparez une copie (scripts/dev/copy-data-profile.sh) et passez-la dans ${DEV_DATA_DIR_ENV}, ` +
        `ou posez ${DEV_USE_REAL_DATA_ENV}=1 pour ouvrir volontairement la vraie base`,
    );
  }
  if (wantsRealData) return refuse(`${DEV_USE_REAL_DATA_ENV}=1 et une copie désignée en même temps : choisissez l'un des deux`);

  if (o.isPackaged && !o.packagedDevProfileAllowed) return refuse("réservé au développement et aux builds d'essai non signés");
  if (!path.isAbsolute(raw)) return refuse("chemin absolu attendu");
  try {
    lstatSync(raw);
    if (!statSync(raw).isDirectory()) return refuse("ce n'est pas un dossier");
  } catch {
    return refuse("dossier introuvable (créez la copie d'abord)");
  }

  const dir = real(raw);
  // Dossiers du VRAI profil à protéger : userData, et le dataRoot que son storage.json désigne (la base peut vivre
  // ailleurs, ex. ~/Desktop/praxia-ia).
  const protectedPaths = [o.defaultUserData];
  let realStorage: string | null = null;
  try {
    realStorage = readFileSync(path.join(o.defaultUserData, "storage.json"), "utf8");
  } catch {
    realStorage = null; // pas de storage.json : pas de dataRoot séparé à protéger
  }
  if (realStorage !== null) {
    let realRoot: unknown;
    try {
      realRoot = (JSON.parse(realStorage) as { dataRoot?: unknown }).dataRoot;
    } catch {
      return refuse("storage.json du vrai dossier illisible : impossible de savoir quelles données protéger");
    }
    if (typeof realRoot === "string") protectedPaths.push(realRoot);
  }
  for (const p of protectedPaths) {
    if (overlaps(dir, p)) {
      return refuse("le dossier ne doit ni être, ni contenir, ni se trouver dans le vrai dossier de données");
    }
  }

  // La base peut vivre hors du dossier de configuration (storage.json → dataRoot, ex. disque externe) :
  // une copie dont storage.json pointe ailleurs ouvrirait la VRAIE base.
  const storageJson = path.join(dir, "storage.json");
  let storageText: string | null = null;
  try {
    storageText = readFileSync(storageJson, "utf8");
  } catch {
    storageText = null;
  }
  if (storageText !== null) {
    let dataRoot: unknown;
    try {
      dataRoot = (JSON.parse(storageText) as { dataRoot?: unknown }).dataRoot;
    } catch {
      return refuse("storage.json illisible dans la copie");
    }
    // Relatif : l'app le résoudrait contre son dossier courant, pas contre la copie.
    if (typeof dataRoot === "string" && !path.isAbsolute(dataRoot)) {
      return refuse(`storage.json de la copie : dataRoot doit être un chemin absolu (${dataRoot})`);
    }
    if (typeof dataRoot === "string" && !within(real(dataRoot), dir)) {
      return refuse(`storage.json de la copie pointe hors de la copie (${dataRoot}) : corrigez dataRoot`);
    }
  }
  // Un lien symbolique DANS la copie qui en sort (data/praxia.db, server/storage → vraie base) ouvrirait la vraie
  // base malgré la copie : refusé, même vérification que copy-data-profile.sh (lien cassé ou relatif inclus).
  const escaping = firstEscapingLink(dir);
  if (escaping !== null) {
    return refuse(`lien symbolique qui sort de la copie (${escaping}) : remplacez-le par une vraie copie`);
  }
  return { kind: "profile", dir };
}

// Premier lien symbolique sous `dir` (chemin résolu) dont la cible réelle n'est pas dans `dir` ; `null` sinon.
// Les dossiers liés ne sont jamais parcourus (un lien vers un dossier de la copie y est déjà parcouru).
function firstEscapingLink(dir: string): string | null {
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop() as string;
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(cur, e.name);
      if (e.isSymbolicLink()) {
        let target: string;
        try {
          target = realpathSync(full);
        } catch {
          // Lien cassé : sa cible (absolue ou relative au dossier du lien) pourrait apparaître plus tard hors copie.
          target = path.resolve(cur, readlinkSync(full));
        }
        if (!within(target, dir)) return path.relative(dir, full);
      } else if (e.isDirectory()) {
        stack.push(full);
      }
    }
  }
  return null;
}

/**
 * Choix d'un dossier de stockage pendant l'essai (« Choisir le stockage », écran d'accueil d'un profil vide) :
 * seul un dossier DANS la copie est accepté, liens symboliques résolus. La copie a été vérifiée au lancement
 * (elle ne recouvre ni le vrai dossier ni le vrai dataRoot) : rester dedans suffit à ne jamais les viser.
 * `profileDir` = dossier d'essai actif, `null` hors essai (aucune restriction).
 */
export function devProfileStorageRefusal(profileDir: string | null, chosen: string): string | null {
  if (profileDir === null) return null;
  if (path.isAbsolute(chosen) && within(real(chosen), real(profileDir))) return null;
  return `Mode données d'essai (${DEV_DATA_DIR_ENV}) : le stockage doit rester dans la copie (${profileDir}).`;
}

const DEV_TITLE_PREFIX: Record<DevTrialMode, string> = {
  profile: "Données d'essai — ",
  "real-trial": "Build d'essai (vraie base) — ",
  probe: "Sonde — ",
};

/** Titre de fenêtre : préfixé en mode d'essai (Dock, menu Fenêtre, Mission Control). */
export function devProfileWindowTitle(active: boolean, title: string, mode: DevTrialMode = "profile"): string {
  const prefix = DEV_TITLE_PREFIX[mode];
  if (!active || title.startsWith(prefix)) return title;
  return prefix + title;
}

/**
 * Bandeau permanent « Données d'essai », injecté par le processus principal (insertCSS) à chaque page chargée :
 * pastille fixe en bas au centre, au-dessus de tout, qui n'intercepte aucun clic. Couleur = token `--warning`
 * du design system (repli sur sa valeur claire pour les pages sans les tokens, ex. la page d'attente).
 * Injecté en origine « user » avec !important : la page ne peut pas le masquer.
 */
const DEV_BANNER_TEXT: Record<DevTrialMode, string> = {
  profile: "Données d’essai — copie, pas la vraie base",
  "real-trial": "Build d’essai — VRAIE base",
  probe: "Sonde — dossier jetable, aucun service démarré",
};

export function devTrialBannerCss(mode: DevTrialMode): string {
  return `html::after {
  content: "${DEV_BANNER_TEXT[mode]}" !important;
  position: fixed !important;
  bottom: 8px !important;
  left: 50% !important;
  transform: translateX(-50%) !important;
  z-index: 2147483647 !important;
  pointer-events: none !important;
  padding: 4px 12px !important;
  border-radius: 9999px !important;
  font: 600 12px/1.4 Inter, system-ui, sans-serif !important;
  background: oklch(var(--warning, 0.75 0.15 70)) !important;
  color: oklch(var(--foreground, 0.145 0 0)) !important;
}`;
}

export const DEV_PROFILE_BANNER_CSS = devTrialBannerCss("profile");
