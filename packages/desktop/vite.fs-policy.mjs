// Politique `server.fs` du serveur de dev du renderer, quand il est servi hors du poste du développeur (mode
// navigateur partagé : dev-app et banc procès, PRAXIA_VITE_FS_STRICT=1). Seule implémentation, branchée par vite.config.ts. Par défaut vite sert par /@fs/ tout le dépôt (racine de l'espace de travail) :
// ici, seulement packages/desktop, le magasin pnpm (node_modules/.pnpm, sans .pnpm/node_modules) et les paquets de
// l'espace de travail dont le renderer dépend.
// Sans la variable : undefined, comportement de dev inchangé. Fichier .mjs sans dépendance : importable par les
// tests du banc sans installer les dépendances du desktop.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve, sep } from "node:path";

/** Refusés même sous une racine permise (les quatre premiers sont les refus par défaut de vite). */
export const REFUS = [
  ".env",
  ".env.*",
  "*.{crt,pem,key}",
  "**/.git/**",
  // Propres au banc : vérité des affaires, procès (jetons des camps, actes), secrets du banc.
  "**/banc-proces/**",
  "**/runs/**",
  "**/verite/**",
  "**/.jeton-*",
  "**/.secret-*",
  "**/.secrets/**",
  // pnpm range sous .pnpm/node_modules/ des liens hissés, dont un vers CHAQUE paquet de l'espace de travail
  // (@praxia/*) : sans ce refus, l'autorisation du magasin servirait tout le dépôt par ce détour (les dépendances
  // réelles sont servies par leur chemin réel, .pnpm/<paquet>@<version>/…).
  "**/node_modules/.pnpm/node_modules/**",
];

function lirePaquet(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  } catch {
    return null;
  }
}

/** Dossiers des paquets de l'espace de travail atteints depuis `desktopDir` par des dépendances `workspace:`. */
function paquetsEspace(desktopDir) {
  const racinePaquets = dirname(desktopDir);
  const parNom = new Map();
  for (const nom of readdirSync(racinePaquets)) {
    const p = lirePaquet(join(racinePaquets, nom));
    if (p?.name) parNom.set(p.name, join(racinePaquets, nom));
  }
  const vus = new Set();
  const file = [desktopDir];
  while (file.length > 0) {
    const p = lirePaquet(file.shift());
    for (const [nom, version] of Object.entries({ ...p?.dependencies, ...p?.devDependencies })) {
      const dir = parNom.get(nom);
      if (typeof version === "string" && version.startsWith("workspace:") && dir && !vus.has(dir)) {
        vus.add(dir);
        file.push(dir);
      }
    }
  }
  return [...vus];
}

function permis(desktopDir) {
  const depot = resolve(desktopDir, "..", "..");
  return [desktopDir, join(depot, "node_modules", ".pnpm"), ...paquetsEspace(desktopDir)];
}

export function fsDuRenderer(env, desktopDir) {
  if (env.PRAXIA_VITE_FS_STRICT !== "1") return undefined;
  return { strict: true, allow: permis(desktopDir), deny: REFUS };
}

/** Motif glob de REFUS en expression régulière (`**`, `*`, `{a,b}`). Sans `/` : comparé au nom seul, comme vite. */
function motif(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (glob.startsWith("**/", i)) {
      re += "(?:.*/)?";
      i += 2;
    } else if (glob.startsWith("/**", i) && i + 3 === glob.length) {
      re += "(?:/.*)?";
      i += 2;
    } else if (c === "*") re += "[^/]*";
    else if (c === "{") re += "(?:";
    else if (c === "}") re += ")";
    else if (c === ",") re += "|";
    else re += c.replace(/[.+?^$()|[\]\\]/g, "\\$&");
  }
  const r = new RegExp(`^${re}$`);
  return glob.includes("/") ? (p) => r.test(p) : (p) => r.test(basename(p));
}

const REFUS_RE = REFUS.map(motif);
const sous = (p, dir) => p === dir || p.startsWith(dir.endsWith(sep) ? dir : dir + sep);

/**
 * Plugin vite (PRAXIA_VITE_FS_STRICT=1 seulement ; sinon aucun) : avant les intergiciels de vite, chaque fichier
 * demandé (/@fs/… ou relatif à la racine) est jugé sur son chemin demandé ET sur son chemin réel (liens résolus) :
 * hors des dossiers permis, ou pris par un motif de REFUS, ou carte de source des dépendances pré-groupées → 403.
 * Vite seul compare le chemin demandé : un lien symbolique posé dans le desktop vers verite/ passerait.
 */
export function gardeFsReelle(env, desktopDir) {
  if (env.PRAXIA_VITE_FS_STRICT !== "1") return [];
  const allow = permis(desktopDir).map((d) => (existsSync(d) ? realpathSync(d) : d));
  const allowDemande = permis(desktopDir);
  const refuse = (chemin, dirs) => !dirs.some((d) => sous(chemin, d)) || REFUS_RE.some((m) => m(chemin));
  const exiger = createRequire(join(desktopDir, "package.json"));
  const jugerChemin = (chemin) => {
    if (/[\\/]node_modules[\\/]\.vite[\\/]deps[\\/].*\.map$/.test(chemin)) return true;
    if (refuse(chemin, allowDemande)) return true;
    if (!existsSync(chemin)) return false;
    let reel;
    try {
      reel = realpathSync(chemin);
    } catch {
      return true;
    }
    return refuse(reel, allow);
  };
  const juger = (url) => {
    const brut = String(url ?? "/").split(/[?#]/)[0];
    let decode;
    try {
      decode = decodeURIComponent(brut);
    } catch {
      return true;
    }
    if (decode.includes("\0")) return true;
    if (decode.startsWith("/@id/")) {
      // /@id/<id> : vite résout l'identifiant puis sert le fichier. Virtuel (__x00__) : permis ; chemin (absolu ou
      // relatif à la racine) : jugé des deux façons ; nom de paquet : jugé sur le fichier qu'il désigne.
      let id = decode.slice(5);
      try {
        id = decodeURIComponent(id);
      } catch {
        return true;
      }
      if (id.includes("\0")) return true;
      if (id.startsWith("__x00__")) return false;
      if (REFUS_RE.some((m) => m(id))) return true;
      if (id.startsWith("/")) return jugerChemin(resolve(id)) || jugerChemin(resolve(desktopDir, `.${resolve("/", id)}`));
      if (id.startsWith(".")) return jugerChemin(resolve(desktopDir, id));
      let fichier;
      try {
        fichier = exiger.resolve(id);
      } catch {
        return false; // module virtuel d’un greffon (__vite-browser-external…) : aucun fichier du dépôt derrière
      }
      return jugerChemin(fichier);
    }
    if (decode.startsWith("/@") && !decode.startsWith("/@fs/")) return false; // modules virtuels de vite
    return jugerChemin(decode.startsWith("/@fs/") ? resolve(decode.slice(4)) : resolve(desktopDir, `.${resolve("/", decode)}`));
  };
  return [
    {
      name: "praxia-banc-fs-reel",
      configureServer(serveur) {
        serveur.middlewares.use((req, res, next) => {
          if (!juger(req.url)) return next();
          res.statusCode = 403;
          res.setHeader("content-type", "text/plain; charset=utf-8");
          res.end("Restricted");
        });
      },
    },
  ];
}
