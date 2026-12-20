// Sidecar de statistiques de la bibliothèque : nombre de documents DISTINCTS par
// type de source. Le GROUP BY sur le vrai index (32 M de chunks, 16 Go) coûte
// ~80 s → calculé UNE FOIS par version de pack (à l'installation, comme les
// sidecars offset-index), puis lu instantanément par l'endpoint /stats.
import { readFile, writeFile, access } from "node:fs/promises";
import { join } from "node:path";
import { createRequire } from "node:module";

import { resolveLegalPackKeyHex } from "./legal-pack-db.js";

export const LIBRARY_STATS_SIDECAR = "library-stats.v1.json";

export interface LegalLibraryStats {
  packVersion: string;
  computedAt: string;
  totalDocuments: number;
  documentsBySourceKind: Record<string, number>;
  /**
   * Paths des paliers additionnels comptés dans ces stats (ex. « jurisprudence »).
   * Sert l'invalidation : si un palier présent sur disque n'y figure pas, le
   * sidecar est périmé et recalculé (couvre l'install où le Cœur est compté AVANT
   * la fin de la jurisprudence). Absent = ancien sidecar (Cœur seul).
   */
  countedTiers?: string[];
}

interface ActiveTier {
  /** Nom du palier = sourceKind attendu (ex. « case_law »). */
  tier: string;
  /** Sous-dossier relatif du palier dans active/<jid>/ (ex. « jurisprudence »). */
  path: string;
}

async function readPackManifest(
  activeDir: string,
): Promise<{ version: string; additionalTiers: ActiveTier[] }> {
  const manifest = JSON.parse(await readFile(join(activeDir, "manifest.json"), "utf8")) as {
    version?: string;
    additionalTiers?: Array<{ tier?: unknown; path?: unknown }>;
  };
  const additionalTiers: ActiveTier[] = [];
  if (Array.isArray(manifest.additionalTiers)) {
    for (const t of manifest.additionalTiers) {
      // Garde anti-traversal : le path est un segment simple (jamais « ../ »).
      if (typeof t?.tier === "string" && typeof t?.path === "string" && /^[a-z0-9-]{1,80}$/.test(t.path)) {
        additionalTiers.push({ tier: t.tier, path: t.path });
      }
    }
  }
  return { version: manifest.version ?? "unknown", additionalTiers };
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function readLegalLibraryStats(activeDir: string): Promise<LegalLibraryStats | null> {
  try {
    const raw = await readFile(join(activeDir, LIBRARY_STATS_SIDECAR), "utf8");
    return JSON.parse(raw) as LegalLibraryStats;
  } catch {
    return null;
  }
}

// Typage minimal local du driver natif (le paquet n'expédie pas de .d.ts exploitable ici).
interface MinimalSqliteDb {
  pragma(source: string): unknown;
  prepare(sql: string): {
    all(): Array<{ kind: string; docs: number }>;
    get(): { name: string } | undefined;
  };
  close(): void;
}

/**
 * Compte les documents DISTINCTS par sourceKind d'UN index `search.sqlite` et
 * les AJOUTE à l'accumulateur (un palier apporte ses propres sourceKinds, ex.
 * jurisprudence → case_law). External-content : les colonnes affichables vivent
 * dans `legal_chunks` (la vtable FTS n'a ni sourceKind ni documentId) ; sinon on
 * garde l'ancien chemin (index all-in-fts legacy) pour rester compatible.
 */
function countInto(
  Database: new (path: string, options: { readonly: boolean }) => MinimalSqliteDb,
  sqlitePath: string,
  acc: Record<string, number>,
): void {
  // Le pack est chiffré au repos : poser la clé du coffre avant toute lecture.
  // Clé absente/mal formée → on ne compte pas (best-effort, le sidecar reste en
  // mode dégradé ; cf. ensureLegalLibraryStatsSidecar best-effort par palier).
  const keyHex = resolveLegalPackKeyHex();
  if (keyHex === null) return;
  const db = new Database(sqlitePath, { readonly: true });
  try {
    db.pragma("cipher='sqlcipher'");
    db.pragma(`hexkey='${keyHex}'`);
    db.pragma("user_version");
    const hasContent =
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='legal_chunks'")
        .get() != null;
    const groupTable = hasContent ? "legal_chunks" : "legal_chunks_fts";
    const rows = db
      .prepare(
        `SELECT sourceKind AS kind, COUNT(DISTINCT documentId) AS docs FROM ${groupTable} GROUP BY sourceKind`,
      )
      .all();
    for (const row of rows) {
      acc[row.kind] = (acc[row.kind] ?? 0) + row.docs;
    }
  } finally {
    db.close();
  }
}

/**
 * Calcule et persiste le sidecar si absent, si la version du pack a changé, OU si
 * un palier additionnel (jurisprudence) est désormais présent sur disque mais
 * pas encore reflété dans les stats (cas réel : les stats sont calculées à
 * l'install du Cœur, AVANT la fin du téléchargement de la jurisprudence ; sans
 * cette invalidation, « Décisions de justice » n'apparaissait jamais). Idempotent ;
 * le COUNT(DISTINCT) est long sur le vrai pack → à appeler depuis un warmup
 * (install / boot / fin d'un palier), jamais sur le chemin d'une requête.
 */
export async function ensureLegalLibraryStatsSidecar(activeDir: string): Promise<void> {
  const { version, additionalTiers } = await readPackManifest(activeDir);

  // Paliers dont l'index est réellement posé sur disque → leurs sourceKinds
  // DOIVENT figurer dans les stats. Sinon le sidecar est périmé.
  const presentTiers: ActiveTier[] = [];
  for (const tier of additionalTiers) {
    if (await fileExists(join(activeDir, tier.path, "search.sqlite"))) presentTiers.push(tier);
  }

  const existing = await readLegalLibraryStats(activeDir);
  // Périmé si la version diffère OU si un palier présent sur disque n'a pas
  // encore été compté (path absent de countedTiers). Path-based → robuste même si
  // le Cœur produit déjà ce sourceKind (ne dépend pas de l'unicité des kinds).
  const countedTiers = existing?.countedTiers ?? [];
  const upToDate =
    existing !== null &&
    existing.packVersion === version &&
    presentTiers.every((t) => countedTiers.includes(t.path));
  if (upToDate) return;

  const require = createRequire(import.meta.url);
  const Database = require("better-sqlite3-multiple-ciphers") as new (
    path: string,
    options: { readonly: boolean },
  ) => MinimalSqliteDb;

  const documentsBySourceKind: Record<string, number> = {};
  // Cœur (statute / regulation / convention / constit).
  countInto(Database, join(activeDir, "search.sqlite"), documentsBySourceKind);
  // Paliers additionnels présents (jurisprudence → case_law). Best-effort par
  // palier : l'échec d'un comptage ne doit pas faire perdre les stats du Cœur.
  for (const tier of presentTiers) {
    try {
      countInto(Database, join(activeDir, tier.path, "search.sqlite"), documentsBySourceKind);
    } catch {
      // Palier illisible (corrompu / verrou) → on garde le reste.
    }
  }

  const total = Object.values(documentsBySourceKind).reduce((sum, n) => sum + n, 0);
  const stats: LegalLibraryStats = {
    packVersion: version,
    computedAt: new Date().toISOString(),
    totalDocuments: total,
    documentsBySourceKind,
    countedTiers: presentTiers.map((t) => t.path),
  };
  await writeFile(join(activeDir, LIBRARY_STATS_SIDECAR), JSON.stringify(stats, null, 2), "utf8");
}
