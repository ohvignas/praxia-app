import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { afterEach, describe, expect, it } from "vitest";

import {
  signManifest,
  validateLegalPackDirectory,
  type JurisdictionId,
  type LegalPackManifest,
  type LegalSourceKind,
} from "../src/index.js";

let dir = "";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const privateKeyPem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const publicKeyPem = publicKey.export({ format: "pem", type: "spki" }).toString();

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

describe("legal pack validation", () => {
  it("requires every artifact hash to match the manifest", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result).toEqual({ valid: true, errors: [], issues: [] });
  });

  it("reports artifact hash mismatches", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-pack-"));
    await writeFile(join(dir, "chunks.jsonl"), "tampered");
    const manifest: LegalPackManifest = {
      packId: "praxia-legal-fr",
      jurisdictionId: "FR",
      version: "2026.05.21",
      generatedAt: "2026-05-21T00:00:00.000Z",
      minAppVersion: "0.1.0",
      coverage: {
        label: "France - base juridique de test",
        canonicalNotice: "Verifier la source officielle avant tout acte.",
        jurisdictions: ["FR"],
        sourceKinds: ["statute"],
      },
      sourceSnapshot: [
        {
          sourceId: "legifrance",
          checkedAt: "2026-05-21T00:00:00.000Z",
          upstreamVersion: "2026-05-21",
        },
      ],
      artifacts: [{ path: "chunks.jsonl", sha256: "a".repeat(64), bytes: 8, role: "index" }],
    };
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: signManifest(manifest, privateKeyPem),
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("sha256 mismatch");
  });

  it("reports toc artifact hash mismatches", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
    });
    await writeFile(join(dir, "toc.jsonl"), `${JSON.stringify({ title: "tampered" })}\n`);

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("sha256 mismatch: toc.jsonl");
  });

  it("rejects artifact paths that escape the pack directory", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-pack-"));
    const manifest: LegalPackManifest = {
      packId: "praxia-legal-fr",
      jurisdictionId: "FR",
      version: "2026.05.21",
      generatedAt: "2026-05-21T00:00:00.000Z",
      minAppVersion: "0.1.0",
      coverage: {
        label: "France - base juridique de test",
        canonicalNotice: "Verifier la source officielle avant tout acte.",
        jurisdictions: ["FR"],
        sourceKinds: ["statute"],
      },
      sourceSnapshot: [
        {
          sourceId: "legifrance",
          checkedAt: "2026-05-21T00:00:00.000Z",
          upstreamVersion: "2026-05-21",
        },
      ],
      artifacts: [{ path: "../toc.jsonl", sha256: "a".repeat(64), bytes: 1, role: "metadata" }],
    };
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: signManifest(manifest, privateKeyPem),
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("invalid legal pack artifact path");
  });

  it("rejects case law coverage when documents.jsonl has no case_law document", async () => {
    const pack = await writePack({
      coverageSourceKinds: ["case_law"],
      documents: [statuteDocument()],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain(
      "case_law coverage requires at least one case_law document",
    );
  });

  it("accepts case_law coverage backed by constit (no judilibre)", async () => {
    const pack = await writePack({
      coverageSourceKinds: ["case_law"],
      documents: [
        {
          ...caseLawDocument(),
          id: "constit-2026-1000-DC",
          sourceId: "constit",
        },
      ],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.issues.map((issue) => issue.code)).not.toContain(
      "coverage_case_law_missing_document",
    );
    expect(result.valid).toBe(true);
  });

  it("rejects coverage source kinds that do not match documents.jsonl", async () => {
    const pack = await writePack({
      coverageSourceKinds: ["statute"],
      documents: [statuteDocument(), caseLawDocument()],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("coverage.sourceKinds mismatch");
  });

  it("rejects coverage.json that differs from manifest coverage", async () => {
    const pack = await writePack({
      coverageFile: {
        label: "France - base juridique de test",
        canonicalNotice: "Verifier la source officielle avant tout acte.",
        jurisdictions: ["FR"],
        sourceKinds: ["regulation"],
      },
      documents: [statuteDocument()],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("coverage.json does not match manifest coverage");
  });

  it("rejects documents outside the manifest jurisdiction", async () => {
    const pack = await writePack({
      coverageJurisdictions: ["FR", "CA-FED"],
      documents: [
        {
          ...statuteDocument(),
          jurisdictionId: "CA-FED",
        },
      ],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("document jurisdiction mismatch");
  });

  it("rejects coverage jurisdictions that do not match documents.jsonl", async () => {
    const pack = await writePack({
      coverageJurisdictions: ["FR", "CA-FED"],
      documents: [statuteDocument()],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("coverage.jurisdictions mismatch");
  });

  it("rejects tombstones when the deleted document is still present", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
      tombstones: [
        {
          id: "dila-legi-LEGIARTI000032040777",
          documentId: "dila-legi-LEGIARTI000032040777",
          jurisdictionId: "FR",
          sourceId: "dila-legifrance-open-data",
          sourceKind: "statute",
          upstreamId: "LEGIARTI000032040777",
          reason: "dila_suppression_list",
          checkedAt: "2026-05-21T00:00:00.000Z",
        },
      ],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("tombstoned document still present");
  });

  it("rejects tombstones when the deleted document is still present in chunks or citations", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
      tombstones: [tombstone("dila-legi-DELETED")],
      extraChunks: [{ id: "chunk-deleted", documentId: "dila-legi-DELETED" }],
      extraCitations: [{ id: "citation-deleted", documentId: "dila-legi-DELETED" }],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("tombstoned document still present in chunks.jsonl");
    expect(result.errors.join("\n")).toContain(
      "tombstoned document still present in citations.jsonl",
    );
  });

  it("rejects tombstones with invalid metadata fields", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
      tombstones: [
        {
          ...tombstone("dila-legi-DELETED"),
          sourceId: "missing-source",
          checkedAt: "not-a-date",
          metadata: { valid: "yes", invalid: 42 },
        },
      ],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain(
      "tombstones.jsonl sourceId not in manifest sourceSnapshot",
    );
    expect(result.errors.join("\n")).toContain("tombstones.jsonl invalid checkedAt");
    expect(result.errors.join("\n")).toContain("tombstones.jsonl invalid metadata");
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "tombstone_source_unknown",
          artifactPath: "tombstones.jsonl",
          line: 1,
        }),
        expect.objectContaining({
          code: "tombstone_invalid_checked_at",
          artifactPath: "tombstones.jsonl",
          line: 1,
        }),
        expect.objectContaining({
          code: "tombstone_invalid_metadata",
          artifactPath: "tombstones.jsonl",
          line: 1,
        }),
      ]),
    );
  });

  it("rejects tombstones with non-ISO checkedAt values using structured issues", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
      tombstones: [
        {
          ...tombstone("dila-legi-DELETED"),
          checkedAt: "1",
        },
      ],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("tombstones.jsonl invalid checkedAt on line 1");
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "tombstone_invalid_checked_at",
          message: "tombstones.jsonl invalid checkedAt on line 1",
          artifactPath: "tombstones.jsonl",
          line: 1,
        }),
      ]),
    );
  });

  it("reports tombstones artifact read failures without rejecting validation", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
      tombstones: [tombstone("dila-legi-DELETED")],
    });
    await unlink(join(dir, "tombstones.jsonl"));

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("artifact unreadable: tombstones.jsonl");
    expect(result.errors.join("\n")).toContain("tombstones.jsonl unreadable");
  });

  it("reports invalid chunks and citations JSON while checking tombstones", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
      tombstones: [tombstone("dila-legi-DELETED")],
    });
    await writeFile(join(dir, "chunks.jsonl"), "{not-json}\n");
    await writeFile(join(dir, "citations.jsonl"), "{not-json}\n");

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("chunks.jsonl invalid JSON on line 1");
    expect(result.errors.join("\n")).toContain("citations.jsonl invalid JSON on line 1");
  });

  it("rejects an empty tombstones artifact", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
      tombstones: [],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("tombstones.jsonl empty");
  });

  it("rejects a tombstones artifact with a non-metadata role", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
      tombstones: [tombstone("dila-legi-DELETED")],
      tombstonesRole: "index",
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("artifact role mismatch: tombstones.jsonl");
  });

  it("rejects a tombstones file present on disk but missing from the manifest", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
    });
    await writeFile(join(dir, "tombstones.jsonl"), jsonl([tombstone("dila-legi-DELETED")]));

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain(
      "tombstones.jsonl exists but is not listed in the manifest",
    );
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "tombstone_artifact_unlisted",
          artifactPath: "tombstones.jsonl",
        }),
      ]),
    );
  });

  it("requires search.sqlite as an index artifact", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
      includeSearchSqlite: false,
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("missing required artifact: search.sqlite");
  });
});

// Build/staging shape of the new compressed pack format: the four big files ship
// gzip-compressed (.gz present, plain .jsonl absent), there is NO bundled
// search.sqlite, and the manifest carries clientSearchIndex: true.
describe("legal pack validation (compressed / clientSearchIndex pack)", () => {
  it("validates a clientSearchIndex pack whose required artifacts are .gz", async () => {
    const pack = await writeCompressedPack({});

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result).toEqual({ valid: true, errors: [], issues: [] });
  });

  it("rejects a clientSearchIndex pack missing a required .gz artifact (chunks)", async () => {
    const pack = await writeCompressedPack({ omitArtifactPaths: ["chunks.jsonl.gz"] });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("missing required artifact: chunks.jsonl");
  });

  it("runs deep coverage-vs-documents validation on gz documents (was a silent no-op)", async () => {
    // documents.jsonl.gz ships a case_law row, but coverage declares only statute.
    // Before gz-aware validation this mismatch was never detected (valid:true).
    const pack = await writeCompressedPack({
      coverageSourceKinds: ["statute"],
      documentsPlain:
        '{"id":"d1","jurisdictionId":"FR","sourceId":"judilibre","sourceKind":"case_law"}\n',
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("coverage.sourceKinds mismatch");
  });
});

// Prebuilt-index pack (clientSearchIndex:false): the builder ships a signed
// search.sqlite.gz of role search_index instead of asking the client to rebuild
// the FTS index from chunks.jsonl. The validator must require THAT artifact.
describe("legal pack validation (prebuilt search index / clientSearchIndex:false)", () => {
  it("validates a clientSearchIndex:false pack shipping search.sqlite.gz (search_index)", async () => {
    const pack = await writeCompressedPack({
      clientSearchIndex: false,
      includeSearchIndexGz: true,
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result).toEqual({ valid: true, errors: [], issues: [] });
  });

  it("rejects a clientSearchIndex:false pack missing the search.sqlite.gz artifact", async () => {
    const pack = await writeCompressedPack({
      clientSearchIndex: false,
      includeSearchIndexGz: false,
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("missing required artifact: search.sqlite.gz");
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "artifact_required_missing",
          artifactPath: "search.sqlite.gz",
        }),
      ]),
    );
  });

  it("rejects a search.sqlite.gz shipped under the wrong role", async () => {
    const pack = await writeCompressedPack({
      clientSearchIndex: false,
      includeSearchIndexGz: true,
      searchIndexRole: "index",
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("artifact role mismatch: search.sqlite.gz");
  });
});

// Pack shardé (plan pack-sharded-v2) : documents et chunks sont découpés en N
// blocs content-addressed sous shards/, chacun listé comme artefact de son rôle.
describe("legal pack validation (sharded multi-block pack)", () => {
  it("accepts a sharded manifest with several documents and chunks shards", async () => {
    const pack = await writeShardedPack({});

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result).toEqual({ valid: true, errors: [], issues: [] });
  });

  it("rejects a manifest with a duplicate artifact path", async () => {
    const pack = await writeShardedPack({ duplicateFirstDocumentShard: true });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("duplicate artifact path");
    expect(result.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "artifact_path_duplicate" })]),
    );
  });

  it("still accepts a v1 mono-file pack (no regression)", async () => {
    const pack = await writePack({
      documents: [statuteDocument()],
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result).toEqual({ valid: true, errors: [], issues: [] });
  });

  it("runs deep coverage-vs-documents validation on the shard blocks (was a silent skip)", async () => {
    // Un bloc documents shippe une row case_law alors que la coverage ne
    // déclare que statute. Avant le fix, artifactPaths.get("documents.jsonl")
    // était undefined sur un pack shardé → validation silencieusement SKIPPÉE.
    const pack = await writeShardedPack({
      firstDocumentShardPlain:
        '{"id":"d1","jurisdictionId":"FR","sourceId":"judilibre","sourceKind":"case_law"}\n',
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("coverage.sourceKinds mismatch");
  });

  it("detects a tombstoned document still referenced in a sharded chunks block", async () => {
    const pack = await writeShardedPack({
      withTombstoneForDocument: "zz-doc",
      extraChunkShardPlain: '{"documentId":"zz-doc"}\n',
    });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain(
      "tombstoned document still present in chunks.jsonl",
    );
  });

  it("rejects a sharded manifest missing every documents-role artifact", async () => {
    const pack = await writeShardedPack({ omitDocumentShards: true });

    const result = await validateLegalPackDirectory({
      packDir: dir,
      signature: pack.signature,
      signaturePublicKey: publicKeyPem,
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join("\n")).toContain("missing required artifact: documents.jsonl");
  });
});

const SHARDED_DOCUMENT_SHARDS = [
  {
    path: "shards/documents/legi-00-aaaaaaaaaaaa.jsonl.gz",
    plain: '{"id":"d1","jurisdictionId":"FR","sourceId":"legifrance","sourceKind":"statute"}\n',
  },
  {
    path: "shards/documents/legi-01-bbbbbbbbbbbb.jsonl.gz",
    plain: '{"id":"d2","jurisdictionId":"FR","sourceId":"legifrance","sourceKind":"statute"}\n',
  },
  {
    path: "shards/documents/judilibre-cccccccccccc.jsonl.gz",
    plain: '{"id":"d3","jurisdictionId":"FR","sourceId":"judilibre","sourceKind":"statute"}\n',
  },
] as const;

const SHARDED_CHUNK_SHARDS = [
  { path: "shards/chunks/legi-00-dddddddddddd.jsonl.gz", plain: '{"id":"c1"}\n' },
  { path: "shards/chunks/judilibre-eeeeeeeeeeee.jsonl.gz", plain: '{"id":"c2"}\n' },
] as const;

async function writeShardedPack(input: {
  readonly omitDocumentShards?: boolean;
  readonly duplicateFirstDocumentShard?: boolean;
  /** Override du contenu (non compressé) du premier bloc documents. */
  readonly firstDocumentShardPlain?: string;
  /** Bloc chunks additionnel (contenu non compressé). */
  readonly extraChunkShardPlain?: string;
  /** Ajoute un tombstones.jsonl listé au manifest pour ce documentId. */
  readonly withTombstoneForDocument?: string;
}): Promise<{ manifest: LegalPackManifest; signature: string }> {
  dir = await mkdtemp(join(tmpdir(), "praxia-legal-pack-sharded-"));
  await mkdir(join(dir, "shards", "documents"), { recursive: true });
  await mkdir(join(dir, "shards", "chunks"), { recursive: true });
  const coverage = {
    label: "France - base juridique shardée de test",
    canonicalNotice: "Verifier la source officielle avant tout acte.",
    jurisdictions: ["FR" as const],
    sourceKinds: ["statute" as const],
  } satisfies LegalPackManifest["coverage"];

  const artifacts: LegalPackManifest["artifacts"] = [];

  for (const plainArtifact of COMPRESSED_PLAIN_ARTIFACTS) {
    const body =
      plainArtifact.path === "coverage.json"
        ? JSON.stringify(coverage, null, 2)
        : '{"sourceId":"legifrance"}\n';
    await writeFile(join(dir, plainArtifact.path), body);
    artifacts.push(artifactFor(plainArtifact.path, plainArtifact.role, body));
  }
  for (const gzArtifact of COMPRESSED_GZ_ARTIFACTS) {
    if (gzArtifact.path === "documents.jsonl.gz" || gzArtifact.path === "chunks.jsonl.gz") continue;
    artifacts.push(await writeGzArtifact(gzArtifact.path, gzArtifact.role, gzArtifact.plain));
  }
  if (input.omitDocumentShards !== true) {
    for (const [index, shard] of SHARDED_DOCUMENT_SHARDS.entries()) {
      const plain =
        index === 0 && input.firstDocumentShardPlain !== undefined
          ? input.firstDocumentShardPlain
          : shard.plain;
      artifacts.push(await writeGzArtifact(shard.path, "documents", plain));
    }
    if (input.duplicateFirstDocumentShard === true) {
      const first = artifacts.find((artifact) => artifact.path.startsWith("shards/documents/"));
      if (first) artifacts.push({ ...first });
    }
  }
  for (const shard of SHARDED_CHUNK_SHARDS) {
    artifacts.push(await writeGzArtifact(shard.path, "index", shard.plain));
  }
  if (input.extraChunkShardPlain !== undefined) {
    artifacts.push(
      await writeGzArtifact(
        "shards/chunks/extra-ffffffffffff.jsonl.gz",
        "index",
        input.extraChunkShardPlain,
      ),
    );
  }
  if (input.withTombstoneForDocument !== undefined) {
    const tombstoneBody = `${JSON.stringify({
      id: `tomb-${input.withTombstoneForDocument}`,
      documentId: input.withTombstoneForDocument,
      jurisdictionId: "FR",
      sourceId: "legifrance",
      sourceKind: "statute",
      upstreamId: input.withTombstoneForDocument,
      reason: "fixture_deleted",
      checkedAt: "2026-06-12T00:00:00.000Z",
    })}\n`;
    await writeFile(join(dir, "tombstones.jsonl"), tombstoneBody);
    artifacts.push(artifactFor("tombstones.jsonl", "metadata", tombstoneBody));
  }

  const manifest: LegalPackManifest = {
    packId: "praxia-legal-fr",
    jurisdictionId: "FR",
    version: "2026.06.12",
    generatedAt: "2026-06-12T00:00:00.000Z",
    minAppVersion: "1.0.0",
    coverage,
    sourceSnapshot: [
      {
        sourceId: "legifrance",
        checkedAt: "2026-06-12T00:00:00.000Z",
        upstreamVersion: "2026-06-12",
      },
    ],
    clientSearchIndex: true,
    artifacts,
  };
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
  return { manifest, signature: signManifest(manifest, privateKeyPem) };
}

async function writeGzArtifact(
  path: string,
  role: LegalPackManifest["artifacts"][number]["role"],
  plain: string,
): Promise<LegalPackManifest["artifacts"][number]> {
  const compressed = gzipSync(Buffer.from(plain, "utf8"));
  await writeFile(join(dir, path), compressed);
  return {
    path,
    role,
    sha256: createHash("sha256").update(compressed).digest("hex"),
    bytes: compressed.byteLength,
    uncompressedSha256: createHash("sha256").update(plain).digest("hex"),
    uncompressedBytes: Buffer.byteLength(plain),
  };
}

const COMPRESSED_PLAIN_ARTIFACTS = [
  { path: "coverage.json", role: "metadata" as const },
  { path: "sources.jsonl", role: "metadata" as const },
] as const;

const COMPRESSED_GZ_ARTIFACTS = [
  { path: "toc.jsonl.gz", role: "toc" as const, plain: '{"id":"toc-1"}\n' },
  {
    path: "documents.jsonl.gz",
    role: "documents" as const,
    plain: '{"id":"d1","jurisdictionId":"FR","sourceId":"legifrance","sourceKind":"statute"}\n',
  },
  { path: "chunks.jsonl.gz", role: "index" as const, plain: '{"id":"c1"}\n' },
  { path: "citations.jsonl.gz", role: "citations" as const, plain: '{"id":"cit1"}\n' },
] as const;

async function writeCompressedPack(input: {
  readonly omitArtifactPaths?: readonly string[];
  /** Override the (uncompressed) documents.jsonl.gz body, e.g. to inject a coverage mismatch. */
  readonly documentsPlain?: string;
  readonly coverageSourceKinds?: readonly LegalSourceKind[];
  /** Defaults to true (client rebuilds the index). false = prebuilt index shipped. */
  readonly clientSearchIndex?: boolean;
  /** Ship a prebuilt search.sqlite.gz (role search_index by default). */
  readonly includeSearchIndexGz?: boolean;
  /** Override the role of the shipped search.sqlite.gz (to exercise role mismatch). */
  readonly searchIndexRole?: LegalPackManifest["artifacts"][number]["role"];
}): Promise<{ manifest: LegalPackManifest; signature: string }> {
  dir = await mkdtemp(join(tmpdir(), "praxia-legal-pack-gz-"));
  const omit = new Set(input.omitArtifactPaths ?? []);
  const coverage = {
    label: "France - base juridique compressée de test",
    canonicalNotice: "Verifier la source officielle avant tout acte.",
    jurisdictions: ["FR" as const],
    sourceKinds: [...(input.coverageSourceKinds ?? ["statute"])],
  } satisfies LegalPackManifest["coverage"];

  const artifacts: LegalPackManifest["artifacts"] = [];

  for (const plainArtifact of COMPRESSED_PLAIN_ARTIFACTS) {
    if (omit.has(plainArtifact.path)) continue;
    const body =
      plainArtifact.path === "coverage.json"
        ? JSON.stringify(coverage, null, 2)
        : '{"sourceId":"legifrance"}\n';
    await writeFile(join(dir, plainArtifact.path), body);
    artifacts.push(artifactFor(plainArtifact.path, plainArtifact.role, body));
  }

  for (const gzArtifact of COMPRESSED_GZ_ARTIFACTS) {
    if (omit.has(gzArtifact.path)) continue;
    const plain =
      gzArtifact.path === "documents.jsonl.gz" && input.documentsPlain !== undefined
        ? input.documentsPlain
        : gzArtifact.plain;
    const compressed = gzipSync(Buffer.from(plain, "utf8"));
    await writeFile(join(dir, gzArtifact.path), compressed);
    artifacts.push({
      path: gzArtifact.path,
      role: gzArtifact.role,
      sha256: createHash("sha256").update(compressed).digest("hex"),
      bytes: compressed.byteLength,
      uncompressedSha256: createHash("sha256").update(plain).digest("hex"),
      uncompressedBytes: Buffer.byteLength(plain),
    });
  }

  if (input.includeSearchIndexGz === true) {
    artifacts.push(
      await writeGzArtifact("search.sqlite.gz", input.searchIndexRole ?? "search_index", "sqlite fixture\n"),
    );
  }

  const manifest: LegalPackManifest = {
    packId: "praxia-legal-fr",
    jurisdictionId: "FR",
    version: "2026.06.05",
    generatedAt: "2026-06-05T00:00:00.000Z",
    minAppVersion: "0.1.0",
    coverage,
    sourceSnapshot: [
      {
        sourceId: "legifrance",
        checkedAt: "2026-06-05T00:00:00.000Z",
        upstreamVersion: "2026-06-05",
      },
    ],
    clientSearchIndex: input.clientSearchIndex ?? true,
    artifacts,
  };
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
  return { manifest, signature: signManifest(manifest, privateKeyPem) };
}

interface PackDocument {
  readonly id: string;
  readonly jurisdictionId: JurisdictionId;
  readonly sourceId: string;
  readonly sourceKind: LegalSourceKind;
  readonly title: string;
  readonly citation: string;
  readonly url: string;
  readonly parentPath: readonly string[];
  readonly text: string;
}

async function writePack(input: {
  readonly coverageSourceKinds?: readonly LegalSourceKind[];
  readonly coverageJurisdictions?: readonly JurisdictionId[];
  readonly coverageFile?: LegalPackManifest["coverage"];
  readonly documents: readonly PackDocument[];
  readonly tombstones?: readonly Record<string, unknown>[];
  readonly tombstonesRole?: LegalPackManifest["artifacts"][number]["role"];
  readonly extraChunks?: readonly Record<string, unknown>[];
  readonly extraCitations?: readonly Record<string, unknown>[];
  readonly includeSearchSqlite?: boolean;
}): Promise<{ manifest: LegalPackManifest; signature: string }> {
  dir = await mkdtemp(join(tmpdir(), "praxia-legal-pack-"));
  const coverage = {
    label: "France - base juridique de test",
    canonicalNotice: "Verifier la source officielle avant tout acte.",
    jurisdictions: [...(input.coverageJurisdictions ?? ["FR"])],
    sourceKinds: [...(input.coverageSourceKinds ?? documentSourceKinds(input.documents))],
  } satisfies LegalPackManifest["coverage"];
  const files = new Map<string, string>([
    ["coverage.json", JSON.stringify(input.coverageFile ?? coverage, null, 2)],
    [
      "sources.jsonl",
      `${JSON.stringify({
        jurisdictionId: "FR",
        sourceId: "legifrance",
        trust: "official",
        upstreamVersion: "2026-05-21",
        checkedAt: "2026-05-21T00:00:00.000Z",
        sourceKinds: coverage.sourceKinds,
      })}\n`,
    ],
    [
      "toc.jsonl",
      `${JSON.stringify({
        id: "toc-code-civil",
        jurisdictionId: "FR",
        title: "Code civil",
        path: ["Code civil"],
        parentPath: [],
        depth: 1,
      })}\n`,
    ],
    ["documents.jsonl", jsonl(input.documents)],
    [
      "chunks.jsonl",
      jsonl([
        ...input.documents.map((document) => ({
          id: `${document.id}-0001`,
          documentId: document.id,
          title: document.title,
          sourceId: document.sourceId,
          sourceKind: document.sourceKind,
          jurisdictionId: document.jurisdictionId,
          citation: document.citation,
          url: document.url,
          text: document.text,
        })),
        ...(input.extraChunks ?? []),
      ]),
    ],
    [
      "citations.jsonl",
      jsonl([
        ...input.documents.map((document) => ({
          id: document.id,
          documentId: document.id,
          label: document.citation,
          url: document.url,
        })),
        ...(input.extraCitations ?? []),
      ]),
    ],
  ]);
  if (input.includeSearchSqlite !== false) files.set("search.sqlite", "sqlite fixture\n");
  if (input.tombstones) files.set("tombstones.jsonl", jsonl(input.tombstones));

  for (const [path, content] of files) await writeFile(join(dir, path), content);

  const manifest: LegalPackManifest = {
    packId: "praxia-legal-fr",
    jurisdictionId: "FR",
    version: "2026.05.21",
    generatedAt: "2026-05-21T00:00:00.000Z",
    minAppVersion: "0.1.0",
    coverage,
    sourceSnapshot: [
      {
        sourceId: "legifrance",
        checkedAt: "2026-05-21T00:00:00.000Z",
        upstreamVersion: "2026-05-21",
      },
    ],
    artifacts: [
      artifactFor("coverage.json", "metadata", files.get("coverage.json") ?? ""),
      artifactFor("sources.jsonl", "metadata", files.get("sources.jsonl") ?? ""),
      artifactFor("toc.jsonl", "toc", files.get("toc.jsonl") ?? ""),
      artifactFor("documents.jsonl", "documents", files.get("documents.jsonl") ?? ""),
      artifactFor("chunks.jsonl", "index", files.get("chunks.jsonl") ?? ""),
      ...(input.includeSearchSqlite === false
        ? []
        : [artifactFor("search.sqlite", "index", files.get("search.sqlite") ?? "")]),
      artifactFor("citations.jsonl", "citations", files.get("citations.jsonl") ?? ""),
      ...(input.tombstones
        ? [
            artifactFor(
              "tombstones.jsonl",
              input.tombstonesRole ?? "metadata",
              files.get("tombstones.jsonl") ?? "",
            ),
          ]
        : []),
    ],
  };
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
  return { manifest, signature: signManifest(manifest, privateKeyPem) };
}

function artifactFor(
  path: string,
  role: LegalPackManifest["artifacts"][number]["role"],
  content: string,
): LegalPackManifest["artifacts"][number] {
  return {
    path,
    role,
    sha256: createHash("sha256").update(content).digest("hex"),
    bytes: Buffer.byteLength(content),
  };
}

function statuteDocument(): PackDocument {
  return {
    id: "dila-legi-LEGIARTI000032040777",
    jurisdictionId: "FR",
    sourceId: "legifrance",
    sourceKind: "statute",
    title: "Code civil - Article 1103",
    citation: "Code civil, art. 1103",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040777",
    parentPath: ["Code civil"],
    text: "Les contrats legalement formes tiennent lieu de loi.",
  };
}

function tombstone(documentId: string): Record<string, unknown> {
  return {
    id: documentId,
    documentId,
    jurisdictionId: "FR",
    sourceId: "legifrance",
    sourceKind: "statute",
    upstreamId: documentId.replace("dila-legi-", ""),
    reason: "dila_suppression_list",
    checkedAt: "2026-05-21T00:00:00.000Z",
  };
}

function caseLawDocument(): PackDocument {
  return {
    id: "judilibre-6031f6d68f815e2f5c8d6f3a",
    jurisdictionId: "FR",
    sourceId: "judilibre",
    sourceKind: "case_law",
    title: "Cour de cassation - civile - 2026-05-21",
    citation: "Cour de cassation, civile, 2026-05-21, 22-12.345",
    url: "https://www.courdecassation.fr/decision/6031f6d68f815e2f5c8d6f3a",
    parentPath: ["Cour de cassation", "civile"],
    text: "Decision de test.",
  };
}

function documentSourceKinds(documents: readonly PackDocument[]): LegalSourceKind[] {
  return [...new Set(documents.map((document) => document.sourceKind))].sort();
}

function jsonl(values: readonly unknown[]): string {
  return values.map((value) => JSON.stringify(value)).join("\n") + "\n";
}
