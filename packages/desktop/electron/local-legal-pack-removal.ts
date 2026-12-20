// Suppression du pack juridique local, à la demande explicite de l'avocat (« serveur seul » : le pack n'est plus
// consulté). CE CODE EFFACE DES FICHIERS : son périmètre est fermé.
//
// Seuls dossiers visés, construits par ce module et jamais reçus d'un appelant :
//   <dossier de données>/legal-knowledge/active/<juridiction>          (pack de base + paliers de jurisprudence)
//   <dossier de données>/legal-knowledge/rollback/<juridiction>/<v>    (anciennes versions gardées pour retour arrière)
// Chaque dossier doit exister réellement à cet endroit (aucun lien symbolique sur le chemin), porter un
// `manifest.json` de pack de la bonne juridiction, et ne contenir QUE des fichiers de pack (voir PACK_FILE). Au
// moindre doute, rien n'est supprimé.
//
// Règle « dossier partagé » : un fichier d'un type inconnu (note, document, image…) n'importe où dans le dossier du
// pack ⇒ refus `foreign_content`, rien n'est effacé (ni le manifeste ni les index). On ne devine pas ce qu'on peut
// perdre. Un lien symbolique DANS le pack est retiré comme lien : sa cible n'est jamais suivie ni lue.
import type { Stats } from "node:fs";
import { lstat, readFile, readdir, realpath, rm, rmdir } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, parse, sep } from "node:path";

export type PackRemovalRefusal =
  /** Aucun dossier de données, ou chemin vide, relatif ou introuvable. */
  | "no_data_root"
  /** Dossier de données = racine du disque, dossier personnel ou un de ses parents. */
  | "unsafe_data_root"
  | "invalid_jurisdiction"
  /** Un lien symbolique se trouve sur le chemin : le dossier réel est ailleurs. */
  | "symlink"
  /** Le dossier n'a pas la structure d'un pack (pas de `manifest.json` de cette juridiction). */
  | "not_a_pack"
  /** Le dossier du pack contient autre chose que des fichiers de pack : rien n'est supprimé. */
  | "foreign_content"
  /** L'effacement a échoué en cours de route : le pack restant garde son manifeste, la suppression peut être relancée. */
  | "io_error";

export interface PackRemovalTarget {
  path: string;
  bytes: number;
}

export type PackRemovalPlan =
  | { ok: true; targets: PackRemovalTarget[]; bytes: number }
  | { ok: false; refusal: PackRemovalRefusal };

/** Liste fermée : la juridiction devient un nom de dossier, elle ne peut donc contenir ni « / » ni « .. ». */
const JURISDICTIONS: ReadonlySet<string> = new Set(["FR", "CA-FED", "CA-QC", "US-FED", "US-CA", "US-NY"]);

/** Seul « n'existe pas » vaut absent ; EACCES, EPERM, EIO… remontent (⇒ `io_error` chez l'appelant). */
async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw error;
  }
}

/** Métadonnées que macOS sème dans n'importe quel dossier : ignorées à l'inspection, effacées avec le pack. */
const isSystemMetadata = (name: string): boolean => name === ".DS_Store" || name.startsWith("._");

/**
 * Dossier vide, ou qui ne contient que des FICHIERS de métadonnées macOS : c'est le reste d'un effacement interrompu
 * (manifeste déjà effacé, puis le Finder a recréé un `.DS_Store`). Renvoie leur taille totale, ou `null` dès qu'il
 * y a autre chose (fichier, sous-dossier, lien, même vide).
 */
async function onlySystemMetadataFiles(dir: string): Promise<number | null> {
  let total = 0;
  for (const name of await readdir(dir)) {
    if (!isSystemMetadata(name)) return null;
    const st = await lstat(join(dir, name));
    if (!st.isFile()) return null;
    total += st.size;
  }
  return total;
}

/** Fichiers que l'installeur écrit hors manifeste (legal-pack-manager.ts / legal-pack-delta.ts). */
const FIXED_PACK_FILES = [
  "manifest.json",
  "manifest.signature",
  "install-record.json",
  "search.sqlite",
  "search.sqlite-wal",
  "search.sqlite-shm",
  "search.sqlite-journal",
];
/** Cible plate d'un fragment `shards/…` selon son rôle (SHARDED_ROLE_TARGETS de legal-pack-manager.ts). */
const SHARD_TARGETS: Record<string, string> = {
  documents: "documents.jsonl",
  index: "chunks.jsonl",
  citations: "citations.jsonl",
  toc: "toc.jsonl",
};
/** Écriture atomique de l'installeur : `<fichier>.tmp-<pid>-<horodatage>`. */
const ATOMIC_TEMP = /\.tmp-\d+-\d+$/;

class ForeignContent extends Error {}

interface PackSpec {
  files: Set<string>;
  /** Dossiers qui mènent à un fichier cité par le manifeste (ex. `shards`, `shards/chunks`). */
  dirs: Set<string>;
}

/**
 * Ce que le manifeste du dossier autorise : les fichiers qu'il cite, leur forme décompressée (`x.jsonl.gz` →
 * `x.jsonl`, fragments → cible plate du rôle) et les fichiers fixes de l'installeur. Pas d'extension « permise ».
 */
async function readSpec(dir: string, jurisdictionId: string): Promise<PackSpec> {
  let manifest: { artifacts?: unknown; jurisdictionId?: unknown };
  try {
    const mst = await lstat(join(dir, "manifest.json"));
    if (!mst.isFile()) throw new ForeignContent();
    manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as { artifacts?: unknown; jurisdictionId?: unknown };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== undefined && !(error instanceof SyntaxError)) throw error;
    throw new ForeignContent();
  }
  // Un palier d'une autre juridiction n'est pas à nous : il ne se supprime pas avec ce pack.
  if (manifest.jurisdictionId !== jurisdictionId) throw new ForeignContent();
  const files = new Set(FIXED_PACK_FILES);
  const dirs = new Set<string>();
  const artifacts = Array.isArray(manifest.artifacts) ? (manifest.artifacts as unknown[]) : [];
  for (const entry of artifacts) {
    const artifact = entry as { path?: unknown; role?: unknown };
    if (typeof artifact?.path !== "string") continue;
    const path = artifact.path;
    files.add(path);
    if (path.endsWith(".gz")) {
      const flat = path.startsWith("shards/") ? SHARD_TARGETS[String(artifact.role)] : path.slice(0, -3);
      if (flat !== undefined) files.add(flat);
    }
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  }
  return { files, dirs };
}

type Classified =
  | { kind: "link" }
  | { kind: "file"; size: number }
  | { kind: "dir"; spec: PackSpec; rel: string };

/**
 * Jugement d'UNE entrée d'un dossier de pack ; sert à l'inspection ET à l'effacement (aucune entrée n'est effacée
 * sans être jugée au moment même). Lève `ForeignContent` si elle n'est ni citée par le manifeste, ni écrite par
 * l'installeur. Un sous-dossier qui porte son propre `manifest.json` (palier installé) est jugé sur ce manifeste-là,
 * de la même juridiction. `.DS_Store` et `._*` ne sont ignorés que s'ils sont des FICHIERS.
 */
async function classify(dir: string, name: string, spec: PackSpec, rel: string, jurisdictionId: string): Promise<Classified> {
  const full = join(dir, name);
  const st = await lstat(full);
  if (st.isSymbolicLink()) return { kind: "link" }; // retiré comme lien, jamais suivi
  if (st.isFile() && isSystemMetadata(name)) return { kind: "file", size: st.size };
  const relChild = rel === "" ? name : `${rel}/${name}`;
  if (st.isDirectory()) {
    if ((await lstatOrNull(join(full, "manifest.json"))) !== null) {
      return { kind: "dir", spec: await readSpec(full, jurisdictionId), rel: "" };
    }
    if (spec.dirs.has(relChild) || (await onlySystemMetadataFiles(full)) !== null) return { kind: "dir", spec, rel: relChild };
    throw new ForeignContent();
  }
  if (st.isFile() && (spec.files.has(relChild) || spec.files.has(relChild.replace(ATOMIC_TEMP, "")))) {
    return { kind: "file", size: st.size };
  }
  throw new ForeignContent();
}

/** Taille d'un pack, sans suivre aucun lien symbolique ; lève `ForeignContent` au premier fichier étranger. */
async function inspect(dir: string, spec: PackSpec, rel: string, jurisdictionId: string): Promise<number> {
  let total = 0;
  for (const name of await readdir(dir)) {
    const c = await classify(dir, name, spec, rel, jurisdictionId);
    if (c.kind === "file") total += c.size;
    else if (c.kind === "dir") total += await inspect(join(dir, name), c.spec, c.rel, jurisdictionId);
  }
  return total;
}

type DirCheck =
  | { kind: "ok"; bytes: number }
  /** Sans manifeste, vide ou seulement des métadonnées macOS : reste d'un effacement interrompu, retiré tel quel. */
  | { kind: "leftover"; bytes: number }
  | { kind: "absent" }
  | { kind: "refused"; refusal: PackRemovalRefusal };

const refusedWith = (refusal: PackRemovalRefusal): DirCheck => ({ kind: "refused", refusal });

/** Le dossier est-il un pack de cette juridiction, réellement situé à ce chemin, sans rien d'étranger dedans ? */
async function checkPackDir(dir: string, jurisdictionId: string): Promise<DirCheck> {
  try {
    const st = await lstatOrNull(dir);
    if (st === null) return { kind: "absent" };
    if (st.isSymbolicLink()) return refusedWith("symlink");
    if (!st.isDirectory()) return refusedWith("not_a_pack");
    // `dir` est construit depuis le chemin réel du dossier de données : s'il diffère de son chemin réel, un dossier
    // intermédiaire (`legal-knowledge`, `active`…) est un lien symbolique et le contenu vit ailleurs.
    if ((await realpath(dir)) !== dir) return refusedWith("symlink");
    const manifest = join(dir, "manifest.json");
    const mst = await lstatOrNull(manifest);
    if (mst === null) {
      const leftover = await onlySystemMetadataFiles(dir);
      return leftover === null ? refusedWith("not_a_pack") : { kind: "leftover", bytes: leftover };
    }
    if (!mst.isFile()) return refusedWith("not_a_pack");
    let parsed: { jurisdictionId?: unknown };
    try {
      parsed = JSON.parse(await readFile(manifest, "utf8")) as { jurisdictionId?: unknown };
    } catch {
      return refusedWith("not_a_pack");
    }
    if (parsed.jurisdictionId !== jurisdictionId) return refusedWith("not_a_pack");
    return { kind: "ok", bytes: await inspect(dir, await readSpec(dir, jurisdictionId), "", jurisdictionId) };
  } catch (error) {
    return refusedWith(error instanceof ForeignContent ? "foreign_content" : "io_error");
  }
}

/**
 * Ce qui serait supprimé, sans rien supprimer. `targets` vide : aucun pack local sur ce poste.
 * Refus : le pack actif n'est pas vérifiable ; rien ne doit être supprimé, même partiellement.
 */
export async function planLocalPackRemoval(input: {
  dataRoot: string | null | undefined;
  jurisdictionId: string;
  /** Dossier personnel (injecté pour les tests). */
  home?: string;
}): Promise<PackRemovalPlan> {
  if (!JURISDICTIONS.has(input.jurisdictionId)) return { ok: false, refusal: "invalid_jurisdiction" };
  const raw = input.dataRoot;
  if (typeof raw !== "string" || raw.trim().length === 0 || !isAbsolute(raw)) return { ok: false, refusal: "no_data_root" };
  const root = await realpath(raw).catch(() => null);
  if (root === null) return { ok: false, refusal: "no_data_root" };
  const home = await realpath(input.home ?? homedir()).catch(() => input.home ?? homedir());
  // Jamais la racine, le dossier personnel, ni un dossier qui contient le dossier personnel (ex. /Users).
  if (root === parse(root).root || root === home || home.startsWith(root + sep)) {
    return { ok: false, refusal: "unsafe_data_root" };
  }

  const base = join(root, "legal-knowledge");
  const targets: PackRemovalTarget[] = [];
  try {
    const active = join(base, "active", input.jurisdictionId);
    const activeCheck = await checkPackDir(active, input.jurisdictionId);
    if (activeCheck.kind === "refused") return { ok: false, refusal: activeCheck.refusal };
    if (activeCheck.kind === "ok" || activeCheck.kind === "leftover") targets.push({ path: active, bytes: activeCheck.bytes });

    // Anciennes versions : seules celles qui sont des packs vérifiés sont visées ; le reste est laissé en place.
    // Un dossier illisible, lui, bloque tout : on ne sait pas ce qu'il contient.
    const rollbackRoot = join(base, "rollback", input.jurisdictionId);
    const rst = await lstatOrNull(rollbackRoot);
    if (rst !== null && rst.isDirectory() && (await realpath(rollbackRoot)) === rollbackRoot) {
      for (const entry of await readdir(rollbackRoot)) {
        const dir = join(rollbackRoot, entry);
        const check = await checkPackDir(dir, input.jurisdictionId);
        if (check.kind === "ok" || check.kind === "leftover") targets.push({ path: dir, bytes: check.bytes });
        else if (check.kind === "refused" && check.refusal === "io_error") return { ok: false, refusal: "io_error" };
      }
    }
  } catch {
    return { ok: false, refusal: "io_error" };
  }

  return { ok: true, targets, bytes: targets.reduce((n, t) => n + t.bytes, 0) };
}

/**
 * Efface un dossier de pack vérifié, le manifeste EN DERNIER à chaque niveau. Si l'effacement est interrompu (app
 * quittée, fichier occupé), ce qui reste porte encore son manifeste : il est toujours reconnu comme un pack, donc
 * toujours proposé à la suppression. Chaque entrée est rejugée juste avant d'être effacée, et chaque dossier est
 * revérifié (vrai dossier, chemin réel identique) juste avant d'être lu : une entrée étrangère apparue entre la
 * vérification et l'effacement arrête tout (elle et le manifeste restent).
 */
async function removePackDir(dir: string, spec: PackSpec, rel: string, jurisdictionId: string): Promise<void> {
  const st = await lstat(dir);
  if (st.isSymbolicLink() || !st.isDirectory() || (await realpath(dir)) !== dir) throw new SwappedFolder();
  for (const entry of await readdir(dir)) {
    if (entry === "manifest.json") continue;
    const c = await classify(dir, entry, spec, rel, jurisdictionId);
    const full = join(dir, entry);
    if (c.kind === "dir") await removePackDir(full, c.spec, c.rel, jurisdictionId);
    else await rm(full, { force: true });
  }
  await rm(join(dir, "manifest.json"), { force: true });
  await rmdir(dir);
}

class SwappedFolder extends Error {}

/** Retire un reste d'effacement : chaque entrée est rejugée (fichier de métadonnées) juste avant d'être effacée. */
async function removeLeftoverDir(dir: string): Promise<void> {
  const st = await lstat(dir);
  if (st.isSymbolicLink() || !st.isDirectory() || (await realpath(dir)) !== dir) throw new SwappedFolder();
  for (const name of await readdir(dir)) {
    const entry = await lstat(join(dir, name));
    if (!isSystemMetadata(name) || !entry.isFile()) throw new ForeignContent();
    await rm(join(dir, name), { force: true });
  }
  await rmdir(dir);
}

/** Efface un dossier de pack dont le manifeste est celui de `jurisdictionId`, en rejugeant chaque entrée. Lève au moindre doute. */
export async function removeVerifiedPackDir(dir: string, jurisdictionId: string): Promise<void> {
  await removePackDir(dir, await readSpec(dir, jurisdictionId), "", jurisdictionId);
}

export type PackRemovalResult =
  | { status: "removed"; bytes: number; paths: string[] }
  | { status: "nothing_to_remove" }
  /** `alreadyRemoved` : dossiers déjà effacés avant l'échec (présent seulement s'il y en a) ; relancer finit le travail. */
  | { status: "refused"; refusal: PackRemovalRefusal; alreadyRemoved?: string[] };

/**
 * Supprime le pack local. Tout est revérifié ici, juste avant d'effacer : ce que l'écran a affiché ne fait pas foi.
 * `rm` ne suit pas les liens symboliques (un lien dans le pack est retiré, pas sa cible).
 * Idempotent : après un échec partiel, un nouvel appel finit le travail ; sans rien à effacer, `nothing_to_remove`.
 */
export async function removeLocalPack(input: {
  dataRoot: string | null | undefined;
  jurisdictionId: string;
  home?: string;
}): Promise<PackRemovalResult> {
  const plan = await planLocalPackRemoval(input);
  if (!plan.ok) return { status: "refused", refusal: plan.refusal };
  if (plan.targets.length === 0) return { status: "nothing_to_remove" };
  const paths: string[] = [];
  let bytes = 0;
  const fail = (refusal: PackRemovalRefusal): PackRemovalResult =>
    paths.length > 0 ? { status: "refused", refusal, alreadyRemoved: paths } : { status: "refused", refusal };
  for (const target of plan.targets) {
    // Dernière vérification au moment d'effacer (le dossier a pu être remplacé depuis le plan).
    const check = await checkPackDir(target.path, input.jurisdictionId);
    if (check.kind === "absent") continue; // déjà parti : rien à faire
    if (check.kind === "refused") return fail(check.refusal);
    try {
      // Course temporelle : le chemin réel est revérifié juste avant le parcours d'effacement.
      if ((await realpath(target.path)) !== target.path) return fail("symlink");
      if (check.kind === "leftover") await removeLeftoverDir(target.path);
      else await removeVerifiedPackDir(target.path, input.jurisdictionId);
      // Jamais de faux « supprimé » : le dossier doit avoir réellement disparu.
      if ((await lstatOrNull(target.path)) !== null) return fail("io_error");
    } catch (error) {
      return fail(error instanceof ForeignContent ? "foreign_content" : error instanceof SwappedFolder ? "symlink" : "io_error");
    }
    paths.push(target.path);
    bytes += check.bytes;
  }
  return paths.length === 0 ? { status: "nothing_to_remove" } : { status: "removed", bytes, paths };
}

export type RemovalOfferReason =
  /** Juridiction non servie en ligne, ou bibliothèque en ligne désactivée : le pack local sert encore. */
  | "pack_still_used"
  /** La recherche en ligne ne fonctionne pas sur ce poste (serveur injoignable, pas de licence, jeton refusé). */
  | "online_not_working";

/**
 * La suppression n'est proposée que si l'avocat garde un accès au droit : bibliothèque en ligne en service pour
 * cette juridiction, serveur joignable, et jeton réellement obtenu avec la licence de ce poste.
 */
export function removalOffer(input: {
  packStillUsed: boolean;
  serverReachable: boolean;
  tokenObtained: boolean;
}): { offer: true } | { offer: false; reason: RemovalOfferReason } {
  if (input.packStillUsed) return { offer: false, reason: "pack_still_used" };
  if (!input.serverReachable || !input.tokenObtained) return { offer: false, reason: "online_not_working" };
  return { offer: true };
}
