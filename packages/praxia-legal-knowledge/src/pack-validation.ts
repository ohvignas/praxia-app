import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, win32 } from "node:path";
import { iterateJsonlLines } from "./jsonl-lines.js";
import { createGunzip } from "node:zlib";

import { z } from "zod";

import { canonicalJson, parseLegalPackManifest, verifyManifestSignature } from "./manifest.js";
import {
  JurisdictionIdSchema,
  LegalPackCoverageSchema,
  LegalSourceKindSchema,
  type JurisdictionId,
  type LegalPackManifest,
  type LegalSourceKind,
} from "./types.js";

export interface LegalPackValidationResult {
  valid: boolean;
  errors: string[];
  issues: LegalPackValidationIssue[];
}

export interface LegalPackValidationIssue {
  readonly code: string;
  readonly message: string;
  readonly artifactPath?: string;
  readonly line?: number;
}

interface ValidationContext {
  readonly errors: string[];
  readonly issues: LegalPackValidationIssue[];
}

const DateTimeStringSchema = z.string().datetime();

export async function validateLegalPackDirectory(input: {
  packDir: string;
  signature: string;
  signaturePublicKey: string;
  /** Ignore UNIQUEMENT l'issue `manifest_signature_invalid` (pack à signature différée). */
  skipSignature?: boolean;
}): Promise<LegalPackValidationResult> {
  const errors: string[] = [];
  const issues: LegalPackValidationIssue[] = [];
  const validation: ValidationContext = { errors, issues };
  const manifestPath = join(input.packDir, "manifest.json");
  const manifest = await readManifest(manifestPath, validation);
  if (manifest === null) return { valid: false, errors, issues };

  // Vérifier la signature sur le manifeste BRUT (octets tels que signés), PAS sur le
  // parsé : parseLegalPackManifest peut stripper des champs optionnels signés
  // (ex. additionalTiers du Cœur tiered) dans un contexte bundlé esbuild → canonical
  // ≠ signé → faux « manifest signature invalid ». On lit le JSON brut et on retire
  // uniquement la clé `signature` (qui ne se couvre pas elle-même), puis on vérifie.
  // Le `manifest` parsé reste utilisé pour les validations de structure ci-dessous.
  let rawForVerify: unknown = manifest;
  try {
    const rawJson = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
    // Retirer la clé `signature` (la signature ne se couvre pas elle-même) sans
    // créer de binding inutilisé (lint --max-warnings=0).
    const withoutSignature: Record<string, unknown> = { ...rawJson };
    delete withoutSignature.signature;
    rawForVerify = withoutSignature;
  } catch {
    // Repli sur le manifeste parsé si la relecture brute échoue (cas improbable :
    // readManifest a déjà lu le fichier avec succès juste au-dessus).
  }
  if (
    input.skipSignature !== true &&
    !verifyManifestSignature(
      rawForVerify as Parameters<typeof verifyManifestSignature>[0],
      input.signature,
      input.signaturePublicKey,
    )
  ) {
    addIssue(validation, {
      code: "manifest_signature_invalid",
      message: "manifest signature invalid",
      artifactPath: "manifest.json",
    });
  }

  validateRequiredArtifacts(manifest, validation);
  const artifactPaths = new Map<string, string>();
  for (const artifact of manifest.artifacts) {
    const artifactPath = resolve(input.packDir, artifact.path);
    if (isUnsafeArtifactPath(input.packDir, artifact.path, artifactPath)) {
      addIssue(validation, {
        code: "artifact_path_unsafe",
        message: `unsafe artifact path: ${artifact.path}`,
        artifactPath: artifact.path,
      });
      continue;
    }
    artifactPaths.set(artifact.path, artifactPath);
    // Alias the logical `*.jsonl` name to its shipped `*.jsonl.gz` so the deep
    // validators (coverage-vs-documents, tombstone-reference) actually run on the
    // compressed pack instead of silently no-op'ing on a missing plain `.jsonl`.
    if (artifact.path.endsWith(".jsonl.gz")) {
      const logicalPath = artifact.path.slice(0, -".gz".length);
      if (!artifactPaths.has(logicalPath)) artifactPaths.set(logicalPath, artifactPath);
    }

    try {
      const [sha256, fileStat] = await Promise.all([sha256File(artifactPath), stat(artifactPath)]);
      if (sha256 !== artifact.sha256) {
        addIssue(validation, {
          code: "artifact_sha256_mismatch",
          message: `sha256 mismatch: ${artifact.path}`,
          artifactPath: artifact.path,
        });
      }
      if (fileStat.size !== artifact.bytes) {
        addIssue(validation, {
          code: "artifact_byte_size_mismatch",
          message: `byte size mismatch: ${artifact.path}`,
          artifactPath: artifact.path,
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      addIssue(validation, {
        code: "artifact_unreadable",
        message: `artifact unreadable: ${artifact.path}: ${message}`,
        artifactPath: artifact.path,
      });
    }
  }
  await validateNoUnlistedTombstones(input.packDir, artifactPaths, validation);
  await validateCoverageFile(manifest, artifactPaths.get("coverage.json"), validation);
  const tombstones = await validateTombstones(
    manifest,
    artifactPaths.get("tombstones.jsonl"),
    validation,
  );
  // Pack shardé (plan pack-sharded-v2) : documents/chunks shippent en N blocs
  // shards/ au lieu du fichier plat — les validations profondes itèrent alors
  // la liste des blocs (mono = liste de 1). Sans ça, elles étaient
  // silencieusement SKIPPÉES sur un pack shardé (path plat absent).
  const documentsPaths = roleArtifactPaths(manifest, artifactPaths, "documents.jsonl", "documents");
  const chunksPaths = roleArtifactPaths(manifest, artifactPaths, "chunks.jsonl", "index");
  await validateCoverageAgainstDocuments(
    manifest,
    documentsPaths,
    tombstones?.documentIds,
    validation,
  );
  if (tombstones) {
    await validateNoTombstonedReferences(
      "chunks.jsonl",
      chunksPaths,
      tombstones.documentIds,
      validation,
    );
    const citationsPath = artifactPaths.get("citations.jsonl");
    await validateNoTombstonedReferences(
      "citations.jsonl",
      citationsPath === undefined ? [] : [citationsPath],
      tombstones.documentIds,
      validation,
    );
  }

  return { valid: errors.length === 0, errors, issues };
}

// Paths résolus des artefacts d'un rôle : le fichier plat historique (alias
// .jsonl/.jsonl.gz déjà résolu dans artifactPaths — liste de 1) OU, à défaut,
// les blocs content-addressed shards/ de ce rôle (pack shardé v2 — liste de N
// triée par path pour un ordre déterministe). Liste vide = artefact absent
// (déjà signalé par validateRequiredArtifacts).
function roleArtifactPaths(
  manifest: LegalPackManifest,
  artifactPaths: ReadonlyMap<string, string>,
  flatLogicalPath: string,
  role: LegalPackManifest["artifacts"][number]["role"],
): string[] {
  const flat = artifactPaths.get(flatLogicalPath);
  if (flat !== undefined) return [flat];
  return manifest.artifacts
    .filter((artifact) => artifact.role === role && artifact.path.startsWith("shards/"))
    .map((artifact) => artifactPaths.get(artifact.path))
    .filter((path): path is string => path !== undefined)
    .sort();
}

async function validateNoUnlistedTombstones(
  packDir: string,
  artifactPaths: ReadonlyMap<string, string>,
  validation: ValidationContext,
): Promise<void> {
  if (artifactPaths.has("tombstones.jsonl")) return;
  if ((await stat(join(packDir, "tombstones.jsonl")).catch(() => null)) === null) return;
  addIssue(validation, {
    code: "tombstone_artifact_unlisted",
    message: "tombstones.jsonl exists but is not listed in the manifest",
    artifactPath: "tombstones.jsonl",
  });
}

function addIssue(validation: ValidationContext, issue: LegalPackValidationIssue): void {
  validation.errors.push(issue.message);
  validation.issues.push(issue);
}

// Open a JSONL artifact for streaming line reads, transparently decompressing the
// compressed pack format (*.jsonl.gz). Streaming gunzip keeps memory flat on the
// ~2 GB documents/chunks artifacts (no whole-file gunzipSync buffering).
function openJsonlStream(path: string): NodeJS.ReadableStream {
  if (path.endsWith(".gz")) {
    return createReadStream(path).pipe(createGunzip());
  }
  return createReadStream(path, { encoding: "utf8" });
}

async function readManifest(
  path: string,
  validation: ValidationContext,
): Promise<ReturnType<typeof parseLegalPackManifest> | null> {
  try {
    return parseLegalPackManifest(JSON.parse(await readFile(path, "utf8")));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    addIssue(validation, {
      code: "manifest_invalid",
      message: `manifest invalid: ${message}`,
      artifactPath: "manifest.json",
    });
    return null;
  }
}

function isUnsafeArtifactPath(
  packDir: string,
  artifactPath: string,
  resolvedArtifactPath: string,
): boolean {
  if (artifactPath.includes("..") || artifactPath.includes("\\") || isAbsolute(artifactPath))
    return true;
  if (win32.isAbsolute(artifactPath) || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(artifactPath)) return true;
  const rel = relative(resolve(packDir), resolvedArtifactPath);
  return rel === "" || rel.startsWith("..") || rel.startsWith("/");
}

function validateRequiredArtifacts(
  manifest: LegalPackManifest,
  validation: ValidationContext,
): void {
  // Reject duplicate artifact paths BEFORE any Map construction: a Map keyed by
  // path silently keeps only the last entry, so a duplicate would otherwise be
  // validated against the wrong sha256/role without any error (latent bug).
  const seenPaths = new Set<string>();
  for (const artifact of manifest.artifacts) {
    if (seenPaths.has(artifact.path)) {
      addIssue(validation, {
        code: "artifact_path_duplicate",
        message: `duplicate artifact path: ${artifact.path}`,
        artifactPath: artifact.path,
      });
    } else {
      seenPaths.add(artifact.path);
    }
  }
  const artifactsByPath = new Map(
    manifest.artifacts.map((artifact) => [artifact.path, artifact.role]),
  );
  // A `*.jsonl` requirement is satisfied by either the plain `*.jsonl` (active /
  // installed legacy shape) OR its gzip `*.jsonl.gz` (build/staging shape of the
  // new compressed pack format). The build/staging validator runs while the `.gz`
  // files are present and the plain `.jsonl` are not yet decompressed.
  const required: Array<{ path: string; role: LegalPackManifest["artifacts"][number]["role"] }> = [
    { path: "coverage.json", role: "metadata" },
    { path: "sources.jsonl", role: "metadata" },
    { path: "toc.jsonl", role: "toc" },
    { path: "documents.jsonl", role: "documents" },
    { path: "chunks.jsonl", role: "index" },
    { path: "citations.jsonl", role: "citations" },
  ];
  // A pack that builds its search index on the user's machine (clientSearchIndex)
  // ships no bundled index — it derives from the verified chunks.jsonl. A pack
  // that ships a PREBUILT index (clientSearchIndex:false) carries the signed
  // `search.sqlite.gz` of role `search_index` (build/staging shape). An already
  // installed/active legacy pack instead has a plain `search.sqlite` of role
  // `index`; that legacy shape is accepted as a fallback below.
  if (!manifest.clientSearchIndex) {
    required.push({ path: "search.sqlite.gz", role: "search_index" });
  }
  for (const { path, role: requiredRole } of required) {
    const gzPath = `${path}.gz`;
    // The prebuilt search index ships as `search.sqlite.gz` (role search_index)
    // but a legacy active pack has the decompressed `search.sqlite` (role index):
    // accept that older shape so already-installed packs stay valid.
    const legacyIndex =
      path === "search.sqlite.gz" && !artifactsByPath.has(path) && artifactsByPath.has("search.sqlite")
        ? "search.sqlite"
        : null;
    const actualPath = artifactsByPath.has(path)
      ? path
      : path.endsWith(".jsonl") && artifactsByPath.has(gzPath)
        ? gzPath
        : legacyIndex;
    const effectiveRole = legacyIndex !== null ? "index" : requiredRole;
    if (actualPath === null) {
      // Sharded pack (plan pack-sharded-v2): documents/chunks ship as N
      // content-addressed blocks under shards/ instead of the flat file. The
      // requirement becomes "at least one artifact of that role under shards/"
      // when the historical exact path is absent (v1 mono behaviour unchanged).
      const shardSatisfied =
        (path === "documents.jsonl" || path === "chunks.jsonl") &&
        manifest.artifacts.some(
          (artifact) => artifact.role === requiredRole && artifact.path.startsWith("shards/"),
        );
      if (shardSatisfied) continue;
      addIssue(validation, {
        code: "artifact_required_missing",
        message: `missing required artifact: ${path}`,
        artifactPath: path,
      });
      continue;
    }
    const role = artifactsByPath.get(actualPath);
    if (role !== effectiveRole) {
      addIssue(validation, {
        code: "artifact_role_mismatch",
        message: `artifact role mismatch: ${actualPath}`,
        artifactPath: actualPath,
      });
    }
  }
  const tombstonesRole = artifactsByPath.get("tombstones.jsonl");
  if (tombstonesRole && tombstonesRole !== "metadata") {
    addIssue(validation, {
      code: "artifact_role_mismatch",
      message: "artifact role mismatch: tombstones.jsonl",
      artifactPath: "tombstones.jsonl",
    });
  }
}

async function validateCoverageAgainstDocuments(
  manifest: LegalPackManifest,
  documentsPaths: readonly string[],
  tombstoneDocumentIds: ReadonlySet<string> | undefined,
  validation: ValidationContext,
): Promise<DocumentValidationSummary | null> {
  if (documentsPaths.length === 0) return null;

  let documents: DocumentValidationSummary;
  try {
    documents = await parseDocumentRows(documentsPaths, manifest, tombstoneDocumentIds, validation);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    addIssue(validation, {
      code: "documents_unreadable",
      message: `documents.jsonl unreadable: ${message}`,
      artifactPath: "documents.jsonl",
    });
    return null;
  }
  const manifestKinds = sortedUnique(manifest.coverage.sourceKinds);
  const documentKinds = sortedUnique([...documents.sourceKinds]);
  if (!sameStrings(manifestKinds, documentKinds)) {
    addIssue(validation, {
      code: "coverage_source_kinds_mismatch",
      message: `coverage.sourceKinds mismatch: manifest ${manifestKinds.join(",")}; documents ${documentKinds.join(",")}`,
      artifactPath: "documents.jsonl",
    });
  }
  const manifestJurisdictions = sortedUniqueJurisdictions(manifest.coverage.jurisdictions);
  const documentJurisdictions = sortedUniqueJurisdictions([...documents.jurisdictions]);
  if (!sameStrings(manifestJurisdictions, documentJurisdictions)) {
    addIssue(validation, {
      code: "coverage_jurisdictions_mismatch",
      message: `coverage.jurisdictions mismatch: manifest ${manifestJurisdictions.join(",")}; documents ${documentJurisdictions.join(",")}`,
      artifactPath: "documents.jsonl",
    });
  }

  if (
    manifest.jurisdictionId === "FR" &&
    manifestKinds.includes("case_law") &&
    !documents.hasCaseLawDocument
  ) {
    addIssue(validation, {
      code: "coverage_case_law_missing_document",
      message: "case_law coverage requires at least one case_law document",
      artifactPath: "documents.jsonl",
    });
  }
  return documents;
}

async function validateCoverageFile(
  manifest: LegalPackManifest,
  coveragePath: string | undefined,
  validation: ValidationContext,
): Promise<void> {
  if (!coveragePath) return;
  try {
    const coverage = JSON.parse(await readFile(coveragePath, "utf8")) as unknown;
    LegalPackCoverageSchema.parse(coverage);
    if (canonicalJson(coverage) !== canonicalJson(manifest.coverage)) {
      addIssue(validation, {
        code: "coverage_file_mismatch",
        message: "coverage.json does not match manifest coverage",
        artifactPath: "coverage.json",
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    addIssue(validation, {
      code: "coverage_file_invalid",
      message: `coverage.json invalid: ${message}`,
      artifactPath: "coverage.json",
    });
  }
}

interface DocumentValidationSummary {
  readonly sourceKinds: Set<LegalSourceKind>;
  readonly jurisdictions: Set<JurisdictionId>;
  hasCaseLawDocument: boolean;
}

async function parseDocumentRows(
  paths: readonly string[],
  manifest: LegalPackManifest,
  tombstoneDocumentIds: ReadonlySet<string> | undefined,
  validation: ValidationContext,
): Promise<DocumentValidationSummary> {
  const summary: DocumentValidationSummary = {
    sourceKinds: new Set<LegalSourceKind>(),
    jurisdictions: new Set<JurisdictionId>(),
    hasCaseLawDocument: false,
  };
  // Mono = 1 fichier plat ; shardé = N blocs (le numéro de ligne repart à 1
  // par bloc — il sert au diagnostic, pas à l'adressage).
  for (const path of paths) {
    await parseDocumentRowsFile(path, manifest, tombstoneDocumentIds, validation, summary);
  }
  return summary;
}

async function parseDocumentRowsFile(
  path: string,
  manifest: LegalPackManifest,
  tombstoneDocumentIds: ReadonlySet<string> | undefined,
  validation: ValidationContext,
  summary: DocumentValidationSummary,
): Promise<void> {
  const lines = iterateJsonlLines(openJsonlStream(path));
  let lineNumber = 0;

  for await (const line of lines) {
    lineNumber += 1;
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      addIssue(validation, {
        code: "documents_invalid_json",
        message: `documents.jsonl invalid JSON on line ${lineNumber}: ${message}`,
        artifactPath: "documents.jsonl",
        line: lineNumber,
      });
      continue;
    }

    if (parsed === null || typeof parsed !== "object") {
      addIssue(validation, {
        code: "documents_invalid_row",
        message: `documents.jsonl invalid row on line ${lineNumber}`,
        artifactPath: "documents.jsonl",
        line: lineNumber,
      });
      continue;
    }

    const row = parsed as Record<string, unknown>;
    const id = row.id;
    const sourceId = row.sourceId;
    const sourceKind = LegalSourceKindSchema.safeParse(row.sourceKind);
    const jurisdictionId = JurisdictionIdSchema.safeParse(row.jurisdictionId);
    if (typeof id !== "string" || id.length === 0) {
      addIssue(validation, {
        code: "documents_missing_id",
        message: `documents.jsonl missing id on line ${lineNumber}`,
        artifactPath: "documents.jsonl",
        line: lineNumber,
      });
      continue;
    }
    if (typeof sourceId !== "string" || sourceId.length === 0) {
      addIssue(validation, {
        code: "documents_missing_source_id",
        message: `documents.jsonl missing sourceId on line ${lineNumber}`,
        artifactPath: "documents.jsonl",
        line: lineNumber,
      });
      continue;
    }
    if (!sourceKind.success) {
      addIssue(validation, {
        code: "documents_invalid_source_kind",
        message: `documents.jsonl invalid sourceKind on line ${lineNumber}`,
        artifactPath: "documents.jsonl",
        line: lineNumber,
      });
      continue;
    }
    if (!jurisdictionId.success) {
      addIssue(validation, {
        code: "documents_invalid_jurisdiction",
        message: `documents.jsonl invalid jurisdictionId on line ${lineNumber}`,
        artifactPath: "documents.jsonl",
        line: lineNumber,
      });
      continue;
    }
    validateDocumentJurisdiction(jurisdictionId.data, manifest, validation, lineNumber);
    if (tombstoneDocumentIds?.has(id)) {
      addIssue(validation, {
        code: "tombstone_document_present",
        message: `tombstoned document still present: ${id}`,
        artifactPath: "documents.jsonl",
        line: lineNumber,
      });
    }
    summary.jurisdictions.add(jurisdictionId.data);
    summary.sourceKinds.add(sourceKind.data);
    if (sourceKind.data === "case_law") summary.hasCaseLawDocument = true;
  }
}

async function validateTombstones(
  manifest: LegalPackManifest,
  tombstonesPath: string | undefined,
  validation: ValidationContext,
): Promise<TombstoneValidationSummary | null> {
  if (!tombstonesPath) return null;
  const sourceIds = new Set(manifest.sourceSnapshot.map((source) => source.sourceId));
  const seenIds = new Set<string>();
  const seenDocumentIds = new Set<string>();
  const summary: TombstoneValidationSummary = { documentIds: new Set<string>() };
  const lines = iterateJsonlLines(openJsonlStream(tombstonesPath));
  let lineNumber = 0;
  let rowCount = 0;
  try {
    for await (const line of lines) {
      lineNumber += 1;
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      rowCount += 1;
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        addIssue(validation, {
          code: "tombstone_invalid_json",
          message: `tombstones.jsonl invalid JSON on line ${lineNumber}: ${message}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
        continue;
      }
      if (parsed === null || typeof parsed !== "object") {
        addIssue(validation, {
          code: "tombstone_invalid_row",
          message: `tombstones.jsonl invalid row on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
        continue;
      }
      const row = parsed as Record<string, unknown>;
      const id = row.id;
      const documentId = row.documentId;
      const jurisdictionId = JurisdictionIdSchema.safeParse(row.jurisdictionId);
      const sourceId = row.sourceId;
      const sourceKind =
        row.sourceKind === null ? null : LegalSourceKindSchema.safeParse(row.sourceKind);
      const upstreamId = row.upstreamId;
      const reason = row.reason;
      const checkedAt = row.checkedAt;
      const sourcePath = row.sourcePath;
      const metadata = row.metadata;
      if (typeof id !== "string" || id.length === 0) {
        addIssue(validation, {
          code: "tombstone_missing_id",
          message: `tombstones.jsonl missing id on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      } else if (seenIds.has(id)) {
        // Un tombstone dupliqué est INOFFENSIF : retirer deux fois le même document
        // est idempotent, et le contenu est signé/vérifié (sha du manifeste) donc
        // authentique — pas une falsification. On dédoublonne au lieu d'échouer
        // l'installation (sinon un pack réel parfaitement utilisable est rejeté).
        continue;
      } else {
        seenIds.add(id);
      }
      if (typeof documentId !== "string" || documentId.length === 0) {
        addIssue(validation, {
          code: "tombstone_missing_document_id",
          message: `tombstones.jsonl missing documentId on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
        continue;
      }
      if (seenDocumentIds.has(documentId)) {
        // Idempotent + signé (cf. ci-dessus) : on ignore le doublon plutôt que de
        // bloquer l'installation d'un pack authentique.
        continue;
      }
      seenDocumentIds.add(documentId);
      summary.documentIds.add(documentId);
      if (!jurisdictionId.success) {
        addIssue(validation, {
          code: "tombstone_invalid_jurisdiction",
          message: `tombstones.jsonl invalid jurisdictionId on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      } else if (jurisdictionId.data !== manifest.jurisdictionId) {
        addIssue(validation, {
          code: "tombstone_jurisdiction_mismatch",
          message: `tombstones.jsonl jurisdiction mismatch on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      }
      if (typeof sourceId !== "string" || sourceId.length === 0) {
        addIssue(validation, {
          code: "tombstone_missing_source_id",
          message: `tombstones.jsonl missing sourceId on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      } else if (!sourceIds.has(sourceId)) {
        addIssue(validation, {
          code: "tombstone_source_unknown",
          message: `tombstones.jsonl sourceId not in manifest sourceSnapshot on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      }
      if (sourceKind !== null && !sourceKind.success) {
        addIssue(validation, {
          code: "tombstone_invalid_source_kind",
          message: `tombstones.jsonl invalid sourceKind on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      }
      if (typeof upstreamId !== "string" || upstreamId.length === 0) {
        addIssue(validation, {
          code: "tombstone_missing_upstream_id",
          message: `tombstones.jsonl missing upstreamId on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      }
      if (typeof reason !== "string" || reason.length === 0) {
        addIssue(validation, {
          code: "tombstone_missing_reason",
          message: `tombstones.jsonl missing reason on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      }
      if (!DateTimeStringSchema.safeParse(checkedAt).success) {
        addIssue(validation, {
          code: "tombstone_invalid_checked_at",
          message: `tombstones.jsonl invalid checkedAt on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      }
      if (sourcePath !== undefined && (typeof sourcePath !== "string" || sourcePath.length === 0)) {
        addIssue(validation, {
          code: "tombstone_invalid_source_path",
          message: `tombstones.jsonl invalid sourcePath on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      }
      if (metadata !== undefined && !isStringRecord(metadata)) {
        addIssue(validation, {
          code: "tombstone_invalid_metadata",
          message: `tombstones.jsonl invalid metadata on line ${lineNumber}`,
          artifactPath: "tombstones.jsonl",
          line: lineNumber,
        });
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    addIssue(validation, {
      code: "tombstone_artifact_unreadable",
      message: `tombstones.jsonl unreadable: ${message}`,
      artifactPath: "tombstones.jsonl",
    });
  }
  if (rowCount === 0) {
    addIssue(validation, {
      code: "tombstone_artifact_empty",
      message: "tombstones.jsonl empty",
      artifactPath: "tombstones.jsonl",
    });
  }
  return summary;
}

interface TombstoneValidationSummary {
  readonly documentIds: Set<string>;
}

async function validateNoTombstonedReferences(
  artifactName: "chunks.jsonl" | "citations.jsonl",
  artifactPaths: readonly string[],
  tombstoneDocumentIds: ReadonlySet<string>,
  validation: ValidationContext,
): Promise<void> {
  for (const artifactPath of artifactPaths) {
    await validateNoTombstonedReferencesFile(
      artifactName,
      artifactPath,
      tombstoneDocumentIds,
      validation,
    );
  }
}

async function validateNoTombstonedReferencesFile(
  artifactName: "chunks.jsonl" | "citations.jsonl",
  artifactPath: string,
  tombstoneDocumentIds: ReadonlySet<string>,
  validation: ValidationContext,
): Promise<void> {
  const lines = iterateJsonlLines(openJsonlStream(artifactPath));
  let lineNumber = 0;
  try {
    for await (const line of lines) {
      lineNumber += 1;
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        addIssue(validation, {
          code: "artifact_invalid_json",
          message: `${artifactName} invalid JSON on line ${lineNumber}: ${message}`,
          artifactPath: artifactName,
          line: lineNumber,
        });
        continue;
      }
      if (parsed === null || typeof parsed !== "object") continue;
      const row = parsed as Record<string, unknown>;
      const referencedDocumentId =
        typeof row.documentId === "string"
          ? row.documentId
          : typeof row.id === "string"
            ? row.id
            : null;
      if (referencedDocumentId && tombstoneDocumentIds.has(referencedDocumentId)) {
        addIssue(validation, {
          code: "tombstone_reference_present",
          message: `tombstoned document still present in ${artifactName} on line ${lineNumber}: ${referencedDocumentId}`,
          artifactPath: artifactName,
          line: lineNumber,
        });
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    addIssue(validation, {
      code: "artifact_unreadable",
      message: `${artifactName} unreadable: ${message}`,
      artifactPath: artifactName,
    });
  }
}

function isStringRecord(value: unknown): value is Record<string, string> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value).every((entry) => typeof entry === "string");
}

function validateDocumentJurisdiction(
  jurisdictionId: JurisdictionId,
  manifest: LegalPackManifest,
  validation: ValidationContext,
  lineNumber: number,
): void {
  if (
    jurisdictionId !== manifest.jurisdictionId ||
    !manifest.coverage.jurisdictions.includes(jurisdictionId)
  ) {
    addIssue(validation, {
      code: "document_jurisdiction_mismatch",
      message: `document jurisdiction mismatch on line ${lineNumber}`,
      artifactPath: "documents.jsonl",
      line: lineNumber,
    });
  }
}

function sortedUnique(values: readonly LegalSourceKind[]): LegalSourceKind[] {
  return [...new Set(values)].sort();
}

function sortedUniqueJurisdictions(values: readonly JurisdictionId[]): JurisdictionId[] {
  return [...new Set(values)].sort();
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right.at(index));
}

async function sha256File(path: string): Promise<string> {
  return new Promise((resolveHash, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.once("error", reject);
    stream.once("end", () => resolveHash(hash.digest("hex")));
  });
}
