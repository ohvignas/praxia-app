import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { signManifest } from "./manifest.js";
import { createPackIntegrityGate, verifyInstalledPackIntegrity } from "./pack-integrity.js";

// Les 7 artefacts requis par validateRequiredArtifacts + leur rôle.
const ARTIFACTS = [
  { path: "coverage.json", role: "metadata", body: '{"label":"t"}' },
  { path: "sources.jsonl", role: "metadata", body: '{"sourceId":"s1"}\n' },
  { path: "toc.jsonl", role: "toc", body: '{"id":"a"}\n' },
  { path: "documents.jsonl", role: "documents", body: "Article 1: vraie loi en vigueur.\n" },
  { path: "chunks.jsonl", role: "index", body: '{"chunk":"x"}\n' },
  { path: "search.sqlite", role: "index", body: "SQLITEFAKE" },
  { path: "citations.jsonl", role: "citations", body: '{"cite":"x"}\n' },
] as const;

function sha256(s: string): string {
  return createHash("sha256").update(Buffer.from(s, "utf8")).digest("hex");
}

/** Écrit un pack complet et signé dans `dir`. Retourne le PEM de la clé publique. */
function writeSignedPack(dir: string): { pubPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pubPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  mkdirSync(dir, { recursive: true });
  for (const a of ARTIFACTS) writeFileSync(join(dir, a.path), a.body);

  const manifest = {
    packId: "frtest",
    jurisdictionId: "FR",
    version: "2026.06.01",
    generatedAt: "2026-06-01T00:00:00.000Z",
    minAppVersion: "0.1.0",
    coverage: {
      label: "France test",
      canonicalNotice: "Vérifier la source officielle.",
      jurisdictions: ["FR"],
      sourceKinds: ["statute"],
    },
    sourceSnapshot: [
      { sourceId: "s1", checkedAt: "2026-06-01T00:00:00.000Z", upstreamVersion: "v1" },
    ],
    artifacts: ARTIFACTS.map((a) => ({
      path: a.path,
      sha256: sha256(a.body),
      bytes: Buffer.from(a.body, "utf8").length,
      role: a.role,
    })),
  };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
  writeFileSync(join(dir, "manifest.signature"), signManifest(manifest as never, privPem));
  return { pubPem };
}

describe("verifyInstalledPackIntegrity", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "praxia-pack-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("returns ok for an untouched signed pack", async () => {
    const { pubPem } = writeSignedPack(dir);
    const r = await verifyInstalledPackIntegrity({ packDir: dir, signaturePublicKey: pubPem });
    expect(r.ok).toBe(true);
  });

  it("detects a tampered RAG source file (documents.jsonl)", async () => {
    const { pubPem } = writeSignedPack(dir);
    writeFileSync(join(dir, "documents.jsonl"), "Article 1: FAUSSE loi injectée.\n");
    const r = await verifyInstalledPackIntegrity({ packDir: dir, signaturePublicKey: pubPem });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("artifact_sha256_mismatch");
  });

  it("detects a missing manifest signature", async () => {
    const { pubPem } = writeSignedPack(dir);
    rmSync(join(dir, "manifest.signature"));
    const r = await verifyInstalledPackIntegrity({ packDir: dir, signaturePublicKey: pubPem });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("manifest_signature_missing");
  });

  it("caches a verified result and skips re-hash when files are unchanged", async () => {
    const { pubPem } = writeSignedPack(dir);
    const gate = createPackIntegrityGate({ signaturePublicKey: pubPem });
    const first = await gate.verify(dir);
    const second = await gate.verify(dir);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(first.fromCache).toBe(false);
    expect(second.fromCache).toBe(true);
  });
});

// Active / installed shape of the new compressed pack format: the app has
// decompressed each `*.jsonl.gz` to its plain `*.jsonl` and DELETED the `.gz`.
// The manifest still lists the `.gz` artifacts, so the anti-tamper check must
// verify the plain `*.jsonl` on disk against the artifact's uncompressedSha256.
const ACTIVE_GZ_ARTIFACTS = [
  { gzPath: "toc.jsonl.gz", role: "toc", plain: '{"id":"toc-1"}\n' },
  { gzPath: "documents.jsonl.gz", role: "documents", plain: "Article 1: vraie loi en vigueur.\n" },
  { gzPath: "chunks.jsonl.gz", role: "index", plain: '{"chunk":"x"}\n' },
  { gzPath: "citations.jsonl.gz", role: "citations", plain: '{"cite":"x"}\n' },
] as const;

const ACTIVE_PLAIN_ARTIFACTS = [
  { path: "coverage.json", role: "metadata", body: '{"label":"t"}' },
  { path: "sources.jsonl", role: "metadata", body: '{"sourceId":"s1"}\n' },
] as const;

/** Écrit un pack ACTIF (compressé) : artefacts `.gz` au manifest, fichiers plats sur disque. */
function writeActiveCompressedPack(dir: string): { pubPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pubPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  mkdirSync(dir, { recursive: true });
  for (const a of ACTIVE_PLAIN_ARTIFACTS) writeFileSync(join(dir, a.path), a.body);
  // The decompressed plain `.jsonl` are what the app actually reads at runtime.
  for (const a of ACTIVE_GZ_ARTIFACTS) {
    writeFileSync(join(dir, a.gzPath.replace(/\.gz$/, "")), a.plain);
  }

  const manifest = {
    packId: "frtest",
    jurisdictionId: "FR",
    version: "2026.06.05",
    generatedAt: "2026-06-05T00:00:00.000Z",
    minAppVersion: "0.1.0",
    coverage: {
      label: "France test",
      canonicalNotice: "Vérifier la source officielle.",
      jurisdictions: ["FR"],
      sourceKinds: ["statute"],
    },
    sourceSnapshot: [
      { sourceId: "s1", checkedAt: "2026-06-05T00:00:00.000Z", upstreamVersion: "v1" },
    ],
    clientSearchIndex: true,
    artifacts: [
      ...ACTIVE_PLAIN_ARTIFACTS.map((a) => ({
        path: a.path,
        sha256: sha256(a.body),
        bytes: Buffer.from(a.body, "utf8").length,
        role: a.role,
      })),
      ...ACTIVE_GZ_ARTIFACTS.map((a) => ({
        path: a.gzPath,
        // The compressed file's own sha256/bytes (the `.gz` is gone on disk).
        sha256: sha256(`gz:${a.gzPath}`),
        bytes: 999,
        role: a.role,
        uncompressedSha256: sha256(a.plain),
        uncompressedBytes: Buffer.from(a.plain, "utf8").length,
      })),
    ],
  };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
  writeFileSync(join(dir, "manifest.signature"), signManifest(manifest as never, privPem));
  return { pubPem };
}

describe("verifyInstalledPackIntegrity (compressed / clientSearchIndex pack)", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "praxia-pack-gz-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("verifies decompressed plain .jsonl against uncompressedSha256", async () => {
    const { pubPem } = writeActiveCompressedPack(dir);
    const r = await verifyInstalledPackIntegrity({ packDir: dir, signaturePublicKey: pubPem });
    expect(r.ok).toBe(true);
  });

  it("detects tampering of a decompressed RAG source file (documents.jsonl)", async () => {
    const { pubPem } = writeActiveCompressedPack(dir);
    writeFileSync(join(dir, "documents.jsonl"), "Article 1: FAUSSE loi injectée.\n");
    const r = await verifyInstalledPackIntegrity({ packDir: dir, signaturePublicKey: pubPem });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("artifact_sha256_mismatch");
  });
});

// Pack SHARDÉ (v2) installé : le manifest liste N blocs content-addressed
// `shards/{documents,chunks}/<bucket>-<sha12>.jsonl.gz` (avec digests
// uncompressed* par bloc), mais sur disque l'app a CONCATÉNÉ les blocs
// décompressés dans l'ordre du manifest vers les fichiers plats
// (documents.jsonl / chunks.jsonl) et supprimé les `.gz` + `shards/`.
// L'anti-tamper doit vérifier chaque segment du fichier plat contre le
// uncompressedSha256/uncompressedBytes de son bloc.
const DOC_SHARDS = [
  { path: "shards/documents/legi-00-aaaaaaaaaaaa.jsonl.gz", plain: '{"id":"doc-legi-00"}\n' },
  { path: "shards/documents/legi-01-bbbbbbbbbbbb.jsonl.gz", plain: '{"id":"doc-legi-01"}\n' },
  { path: "shards/documents/judilibre-cccccccccccc.jsonl.gz", plain: '{"id":"doc-judilibre"}\n' },
] as const;
const CHUNK_SHARDS = [
  { path: "shards/chunks/legi-00-dddddddddddd.jsonl.gz", plain: '{"chunk":"legi"}\n' },
  { path: "shards/chunks/judilibre-eeeeeeeeeeee.jsonl.gz", plain: '{"chunk":"judilibre"}\n' },
] as const;

/** Écrit un pack ACTIF shardé : blocs au manifest, fichiers plats concaténés sur disque. */
function writeActiveShardedPack(dir: string): { pubPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const pubPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  mkdirSync(dir, { recursive: true });
  for (const a of ACTIVE_PLAIN_ARTIFACTS) writeFileSync(join(dir, a.path), a.body);
  writeFileSync(join(dir, "documents.jsonl"), DOC_SHARDS.map((s) => s.plain).join(""));
  writeFileSync(join(dir, "chunks.jsonl"), CHUNK_SHARDS.map((s) => s.plain).join(""));

  const manifest = {
    packId: "frtest",
    jurisdictionId: "FR",
    version: "2026.06.12",
    generatedAt: "2026-06-12T00:00:00.000Z",
    minAppVersion: "0.2.0",
    coverage: {
      label: "France test",
      canonicalNotice: "Vérifier la source officielle.",
      jurisdictions: ["FR"],
      sourceKinds: ["statute"],
    },
    sourceSnapshot: [
      { sourceId: "s1", checkedAt: "2026-06-12T00:00:00.000Z", upstreamVersion: "v1" },
    ],
    clientSearchIndex: true,
    artifacts: [
      ...ACTIVE_PLAIN_ARTIFACTS.map((a) => ({
        path: a.path,
        sha256: sha256(a.body),
        bytes: Buffer.from(a.body, "utf8").length,
        role: a.role,
      })),
      ...[...DOC_SHARDS, ...CHUNK_SHARDS].map((s) => ({
        path: s.path,
        // sha256/bytes du fichier COMPRESSÉ (le .gz n'existe plus sur disque).
        sha256: sha256(`gz:${s.path}`),
        bytes: 999,
        role: s.path.startsWith("shards/documents/") ? "documents" : "index",
        uncompressedSha256: sha256(s.plain),
        uncompressedBytes: Buffer.from(s.plain, "utf8").length,
      })),
    ],
  };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
  writeFileSync(join(dir, "manifest.signature"), signManifest(manifest as never, privPem));
  return { pubPem };
}

describe("verifyInstalledPackIntegrity (sharded pack, blocs concaténés)", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "praxia-pack-sharded-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("verifies each shard segment of the concatenated flat files", async () => {
    const { pubPem } = writeActiveShardedPack(dir);
    const r = await verifyInstalledPackIntegrity({ packDir: dir, signaturePublicKey: pubPem });
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("detects tampering inside one shard segment of documents.jsonl", async () => {
    const { pubPem } = writeActiveShardedPack(dir);
    // Même taille totale, contenu du 2e bloc altéré.
    writeFileSync(
      join(dir, "documents.jsonl"),
      [DOC_SHARDS[0].plain, '{"id":"doc-INJECTED"}\n', DOC_SHARDS[2].plain].join(""),
    );
    const r = await verifyInstalledPackIntegrity({ packDir: dir, signaturePublicKey: pubPem });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("artifact_sha256_mismatch");
  });

  it("detects extra bytes appended after the last shard", async () => {
    const { pubPem } = writeActiveShardedPack(dir);
    writeFileSync(
      join(dir, "chunks.jsonl"),
      `${CHUNK_SHARDS.map((s) => s.plain).join("")}{"chunk":"INJECTED"}\n`,
    );
    const r = await verifyInstalledPackIntegrity({ packDir: dir, signaturePublicKey: pubPem });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("artifact_sha256_mismatch");
  });

  it("detects a missing concatenated flat file", async () => {
    const { pubPem } = writeActiveShardedPack(dir);
    rmSync(join(dir, "documents.jsonl"));
    const r = await verifyInstalledPackIntegrity({ packDir: dir, signaturePublicKey: pubPem });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("artifact_missing");
  });
});
