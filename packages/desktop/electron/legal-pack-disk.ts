import { statfs } from "node:fs/promises";

/** Marge pour un pack à index PRÉBUILD (Cœur) : l'index est shippé, peu d'à-côté. */
const PREBUILT_MARGIN_BYTES = 2 * 1024 ** 3;
/**
 * Marge pour un palier à index CLIENT (clientSearchIndex, ex. jurisprudence) : le
 * build FTS local crée un journal transitoire de plusieurs Go EN PLUS de l'index
 * final, et on veut laisser la machine utilisable après (jamais saturer à ~0).
 * Constaté en réel : la jurisprudence a rempli un disque de 50 Go libres jusqu'à
 * 9 Go avant d'être stoppée → coussin de 10 Go.
 */
const CLIENT_INDEX_MARGIN_BYTES = 10 * 1024 ** 3;
/**
 * Empreinte TRANSITOIRE d'un index FTS reconstruit côté client, projetée depuis la
 * taille du chunks.jsonl décompressé. Trois postes coexistent au PIC :
 *  - search.sqlite (FTS)                         ≈ 2,3 × chunks (mesuré jurisprudence FR : chunks ~9,7 Go → ~22 Go)
 *  - journal de build FTS                        ≈ 0,2 × chunks
 *  - journal de rollback du `PRAGMA hexrekey`    ≈ 2,3 × chunks  ← chiffrement SQLCipher
 * Le rekey ré-écrit CHAQUE page dans une transaction → son journal grossit jusqu'à
 * ~la taille de la base (~22 Go) EN PLUS de la base. L'ancien 2,5 (search.sqlite +
 * journal de build seulement) OUBLIAIT ce journal de rekey → la garde de démarrage
 * passait puis le chiffrement saturait le disque à ~0 et corrompait l'index
 * (constaté en réel : 50 Go libres → ~0 pendant le rekey de la jurisprudence FR).
 */
const CLIENT_INDEX_SQLITE_FACTOR = 2.3;
const CLIENT_INDEX_BUILD_JOURNAL_FACTOR = 0.2;
const CLIENT_INDEX_REKEY_JOURNAL_FACTOR = 2.3;
const CLIENT_INDEX_FACTOR =
  CLIENT_INDEX_SQLITE_FACTOR + CLIENT_INDEX_BUILD_JOURNAL_FACTOR + CLIENT_INDEX_REKEY_JOURNAL_FACTOR;

interface ArtifactLike {
  path: string;
  bytes: number;
  uncompressedBytes?: number;
  role?: string;
}

/**
 * Empreinte disque PIC d'une installation de pack : staging compressé + pack
 * actif décompressé + index de recherche reconstruit + marge. Le « 3,6 Go »
 * du téléchargement est trompeur : le pack FR occupe ~27 Go une fois installé
 * (constaté en réel — un disque à 8 Go libres a frôlé l'ENOSPC).
 */
export function estimatePackDiskBytes(
  artifacts: readonly ArtifactLike[],
  options: { encrypted?: boolean } = {},
): number {
  const staging = artifacts.reduce((sum, a) => sum + a.bytes, 0);
  const active = artifacts.reduce((sum, a) => sum + (a.uncompressedBytes ?? a.bytes), 0);
  // Pack à index PRÉBUILD (clientSearchIndex:false) : un artefact `search_index`
  // (search.sqlite.gz) est shippé — son décompressé est DÉJÀ dans `active`. On ne
  // projette donc PAS chunks×0,9 par-dessus, sinon l'index est double-compté
  // (~10 Go de trop → refus ENOSPC à tort). Sinon (client reconstruit l'index),
  // on garde la projection.
  const shipsPrebuiltIndex = artifacts.some((a) => a.role === "search_index");
  // Un pack `encrypted` (index chiffré-dès-la-1re-page, journal_mode=OFF) ou un
  // pack à index PRÉBUILD ne fait AUCUN rekey in-place côté client → pas de journal
  // de rekey à budgéter, pas de projection d'index client. Seul le chemin legacy
  // (clientSearchIndex:true NON chiffré) rekey → garde la projection 4,8×chunks.
  const noClientRekey = options.encrypted === true || shipsPrebuiltIndex;
  // Mono : un seul `chunks.jsonl.gz` ; shardé (v2) : N blocs `shards/chunks/…`.
  const chunksUncompressed = artifacts
    .filter((a) => a.path === "chunks.jsonl.gz" || a.path.startsWith("shards/chunks/"))
    .reduce((sum, a) => sum + (a.uncompressedBytes ?? 0), 0);
  // Index prébuild/chiffré → déjà compté dans `active` (ou bâti en place sans pic) ;
  // index client legacy → projeté 4,8× chunks + grosse marge (journal + machine utilisable).
  const index = noClientRekey ? 0 : Math.round(chunksUncompressed * CLIENT_INDEX_FACTOR);
  const margin = noClientRekey ? PREBUILT_MARGIN_BYTES : CLIENT_INDEX_MARGIN_BYTES;
  return staging + active + index + margin;
}

/** Octets libres sur le volume portant `dirPath`. */
export async function freeDiskBytes(dirPath: string): Promise<number> {
  const fs = await statfs(dirPath);
  return fs.bavail * fs.bsize;
}

/**
 * Plancher d'espace libre à NE JAMAIS franchir pendant une install : la machine
 * doit rester utilisable (pas d'ENOSPC système). 8 Go.
 */
export const DISK_SAFETY_FLOOR_BYTES = 8 * 1024 ** 3;

/**
 * Y a-t-il la place de chiffrer en place une base déjà sur disque (`dbBytes`) via
 * `PRAGMA hexrekey` sans saturer ? Le rekey ré-écrit chaque page dans une
 * transaction → son journal de rollback grossit jusqu'à ~la taille de la base, EN
 * PLUS de la base déjà présente. Il faut donc ~`dbBytes` d'espace libre pour le
 * journal + un plancher pour laisser la machine utilisable. Garde-fou
 * calibration-INDÉPENDANTE (taille réelle de la base, pas une projection) : si
 * elle refuse, on supprime l'index plaintext et on retombe sur le streaming des
 * chunks plutôt que de saturer le disque et corrompre l'index.
 */
export function hasRoomToEncryptInPlace(dbBytes: number, freeBytes: number): boolean {
  return freeBytes >= dbBytes + DISK_SAFETY_FLOOR_BYTES;
}
