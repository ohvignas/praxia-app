// Vérifie qu'un pack juridique INSTALLÉ n'a pas été altéré : signature du manifest
// (Ed25519) + SHA-256 de chaque artefact vs `manifest.json`. C'est le rempart
// anti « quelqu'un glisse une fausse donnée dans un fichier servi au RAG ».
//
// La chaîne de confiance : clé publique bundlée dans l'app code-signée (donc
// inviolable) → `manifest.json` + `manifest.signature` installés → SHA-256 des
// artefacts. S'appuie sur validateLegalPackDirectory (déjà testé).
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { verifyManifestSignature } from "./manifest.js";

export interface PackIntegrityResult {
  /** true = pack intègre (signature OK + tous les SHA-256 concordent). */
  ok: boolean;
  /** Premier code d'échec (ex. "artifact_sha256_mismatch", "manifest_signature_missing"). */
  reason?: string;
  errors: string[];
}

/**
 * Vérification complète (lit + re-hash tous les artefacts). Coûteux sur un gros
 * pack → préférer createPackIntegrityGate au runtime (cache).
 */
export async function verifyInstalledPackIntegrity(input: {
  packDir: string;
  signaturePublicKey: string;
}): Promise<PackIntegrityResult> {
  // 1. Lire le manifest (la liste des artefacts + leurs SHA-256 de référence).
  let manifestRaw: string;
  try {
    manifestRaw = await readFile(join(input.packDir, "manifest.json"), "utf8");
  } catch {
    return { ok: false, reason: "manifest_missing", errors: ["manifest.json absent"] };
  }
  // 2. Lire la signature détachée.
  let signature: string;
  try {
    signature = (await readFile(join(input.packDir, "manifest.signature"), "utf8")).trim();
  } catch {
    return {
      ok: false,
      reason: "manifest_signature_missing",
      errors: ["manifest.signature absent du pack installé"],
    };
  }
  let manifest: {
    artifacts?: Array<{ path?: unknown; sha256?: unknown; uncompressedSha256?: unknown; uncompressedBytes?: unknown }>;
  };
  try {
    manifest = JSON.parse(manifestRaw) as {
      artifacts?: Array<{ path?: unknown; sha256?: unknown; uncompressedSha256?: unknown; uncompressedBytes?: unknown }>;
    };
  } catch {
    return { ok: false, reason: "manifest_unparseable", errors: ["manifest.json illisible"] };
  }

  // 3. Authenticité du manifest : signature Ed25519 vs clé publique bundlée.
  //    Si le manifest a été modifié (ou re-signé avec une autre clé) → rejet.
  if (!verifyManifestSignature(manifest as never, signature, input.signaturePublicKey)) {
    return {
      ok: false,
      reason: "manifest_signature_invalid",
      errors: ["signature du manifest invalide (manifest altéré ou clé inconnue)"],
    };
  }

  // 4. Anti-altération : re-hash de chaque artefact vs le SHA-256 du manifest signé.
  //    Toute modification d'un fichier servi au RAG (documents.jsonl, etc.) → rejet.
  //
  //    Pack compressé installé : le manifest liste `*.jsonl.gz`, mais après
  //    activation l'app a décompressé chaque `.gz` en `*.jsonl` plat et SUPPRIMÉ
  //    le `.gz`. On vérifie donc le fichier décompressé (`path` sans `.gz`) contre
  //    `uncompressedSha256`. (search.sqlite n'est pas un artefact du manifest : il
  //    dérive de chunks.jsonl déjà vérifié, donc non re-hashé — c'est voulu.)
  //
  //    Pack SHARDÉ installé (v2) : les blocs `shards/{documents,chunks}/…jsonl.gz`
  //    ont été CONCATÉNÉS (dans l'ordre du manifest) vers documents.jsonl /
  //    chunks.jsonl puis supprimés. Chaque bloc reste vérifiable individuellement :
  //    son contenu décompressé est un SEGMENT contigu du fichier plat, de longueur
  //    `uncompressedBytes`, re-hashé contre `uncompressedSha256` (collecte ici,
  //    vérification segmentée après la boucle).
  const shardGroups = new Map<string, Array<{ path: string; sha256: string; bytes: number }>>();
  for (const artifact of manifest.artifacts ?? []) {
    if (typeof artifact.path !== "string" || typeof artifact.sha256 !== "string") continue;
    const shardFlatPath = shardedFlatTargetFor(artifact.path);
    if (
      shardFlatPath !== null &&
      typeof artifact.uncompressedSha256 === "string" &&
      typeof artifact.uncompressedBytes === "number"
    ) {
      const group = shardGroups.get(shardFlatPath) ?? [];
      group.push({ path: artifact.path, sha256: artifact.uncompressedSha256, bytes: artifact.uncompressedBytes });
      shardGroups.set(shardFlatPath, group);
      continue;
    }
    const target = integrityTargetFor({
      path: artifact.path,
      sha256: artifact.sha256,
      uncompressedSha256: artifact.uncompressedSha256,
    });
    let actual: string;
    try {
      actual = await sha256File(join(input.packDir, target.path));
    } catch {
      return {
        ok: false,
        reason: "artifact_missing",
        errors: [`artefact absent: ${target.path}`],
      };
    }
    if (actual !== target.sha256) {
      return {
        ok: false,
        reason: "artifact_sha256_mismatch",
        errors: [`fichier modifié depuis l'installation: ${target.path}`],
      };
    }
  }

  // 5. Blocs shardés : vérification segment par segment des fichiers plats concaténés.
  for (const [flatPath, segments] of shardGroups) {
    const failure = await verifyConcatenatedShards(join(input.packDir, flatPath), flatPath, segments);
    if (failure !== null) return failure;
  }

  return { ok: true, errors: [] };
}

/**
 * Fichier plat cible d'un bloc shardé, ou null si l'artefact n'est pas un bloc.
 * Convention builder : `shards/<nom>/<bucket>-<sha12>.jsonl.gz` → `<nom>.jsonl`
 * (`shards/documents/…` → documents.jsonl, `shards/chunks/…` → chunks.jsonl).
 */
function shardedFlatTargetFor(artifactPath: string): string | null {
  const match = /^shards\/([a-z]+)\/[^/]+\.jsonl\.gz$/.exec(artifactPath);
  return match === null ? null : `${match[1]}.jsonl`;
}

/**
 * Vérifie qu'un fichier plat est EXACTEMENT la concaténation des blocs shardés,
 * dans l'ordre du manifest : chaque segment de `bytes` octets est re-hashé contre
 * le `uncompressedSha256` de son bloc, et le fichier ne doit contenir AUCUN octet
 * au-delà du dernier segment. Lecture en streaming (1 MiB), jamais tout en RAM.
 */
async function verifyConcatenatedShards(
  filePath: string,
  flatPath: string,
  segments: ReadonlyArray<{ path: string; sha256: string; bytes: number }>,
): Promise<PackIntegrityResult | null> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(filePath, "r");
  } catch {
    return { ok: false, reason: "artifact_missing", errors: [`artefact absent: ${flatPath}`] };
  }
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    for (const segment of segments) {
      const hash = createHash("sha256");
      let remaining = segment.bytes;
      while (remaining > 0) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, remaining));
        if (bytesRead === 0) {
          // Fichier plus court que la somme des blocs → tronqué/altéré.
          return {
            ok: false,
            reason: "artifact_sha256_mismatch",
            errors: [`fichier modifié depuis l'installation: ${flatPath} (bloc ${segment.path})`],
          };
        }
        hash.update(buffer.subarray(0, bytesRead));
        remaining -= bytesRead;
      }
      if (hash.digest("hex") !== segment.sha256) {
        return {
          ok: false,
          reason: "artifact_sha256_mismatch",
          errors: [`fichier modifié depuis l'installation: ${flatPath} (bloc ${segment.path})`],
        };
      }
    }
    // Des octets APRÈS le dernier bloc = contenu injecté hors manifest.
    const { bytesRead } = await handle.read(buffer, 0, 1);
    if (bytesRead !== 0) {
      return {
        ok: false,
        reason: "artifact_sha256_mismatch",
        errors: [`fichier modifié depuis l'installation: ${flatPath} (octets au-delà du dernier bloc)`],
      };
    }
    return null;
  } finally {
    await handle.close();
  }
}

/**
 * Quel fichier re-hasher pour un artefact donné, et contre quel SHA-256.
 * - Artefact gzip (`*.gz`) avec `uncompressedSha256` : on vérifie le fichier
 *   DÉCOMPRESSÉ (`path` sans `.gz`) — le `.gz` n'existe plus sur disque après
 *   activation — contre `uncompressedSha256`.
 * - Artefact gzip sans `uncompressedSha256` (legacy) : repli sur le `.gz` lui-même
 *   vs `sha256`. S'il est absent → `sha256File` lèvera → signalé comme altéré.
 * - Artefact plat : vérifié normalement (`path` vs `sha256`).
 */
function integrityTargetFor(artifact: {
  path: string;
  sha256: string;
  uncompressedSha256?: unknown;
}): { path: string; sha256: string } {
  if (artifact.path.endsWith(".gz") && typeof artifact.uncompressedSha256 === "string") {
    return { path: artifact.path.replace(/\.gz$/, ""), sha256: artifact.uncompressedSha256 };
  }
  return { path: artifact.path, sha256: artifact.sha256 };
}

/** SHA-256 d'un fichier en streaming (gros artefacts, pas de chargement mémoire). */
function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

export interface CachedPackIntegrityResult extends PackIntegrityResult {
  /** true si le résultat vient du cache (pas de re-hash car fichiers inchangés). */
  fromCache: boolean;
}

/**
 * Gate au runtime : vérifie une fois par pack, puis renvoie le cache tant que
 * l'empreinte (taille + mtime de manifest + artefacts) est inchangée. Toute
 * modification d'un fichier change l'empreinte → re-vérification (re-hash).
 * On ne met EN CACHE que les résultats `ok` : un pack altéré est re-vérifié à
 * chaque appel tant qu'il n'est pas réparé/réinstallé.
 */
export function createPackIntegrityGate(opts: { signaturePublicKey: string }) {
  const cache = new Map<string, { fingerprint: string; result: PackIntegrityResult }>();
  return {
    async verify(packDir: string): Promise<CachedPackIntegrityResult> {
      const fp = await fingerprint(packDir);
      const hit = cache.get(packDir);
      if (hit && hit.fingerprint === fp && hit.result.ok) {
        return { ...hit.result, fromCache: true };
      }
      const result = await verifyInstalledPackIntegrity({
        packDir,
        signaturePublicKey: opts.signaturePublicKey,
      });
      if (result.ok) cache.set(packDir, { fingerprint: fp, result });
      else cache.delete(packDir);
      return { ...result, fromCache: false };
    },
  };
}

/** Empreinte bon marché (taille + mtime) de manifest + artefacts — pas de hash. */
async function fingerprint(packDir: string): Promise<string> {
  let artifactPaths: string[] = [];
  try {
    const manifest = JSON.parse(await readFile(join(packDir, "manifest.json"), "utf8")) as {
      artifacts?: Array<{ path?: unknown }>;
    };
    artifactPaths = (manifest.artifacts ?? [])
      .map((a) => a.path)
      .filter((p): p is string => typeof p === "string");
  } catch {
    return "no-manifest";
  }
  const paths = ["manifest.json", "manifest.signature", ...artifactPaths];
  const parts = await Promise.all(
    paths.map(async (p) => {
      try {
        const s = await stat(join(packDir, p));
        return `${p}:${s.size}:${s.mtimeMs}`;
      } catch {
        return `${p}:absent`;
      }
    }),
  );
  return parts.join("|");
}
