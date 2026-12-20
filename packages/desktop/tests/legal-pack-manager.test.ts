import { generateKeyPairSync } from "node:crypto";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import Database from "better-sqlite3-multiple-ciphers";
import { describe, expect, it, vi } from "vitest";

import { createLegalPackManager, decompressGzArtifacts } from "../electron/legal-pack-manager";
import {
  planLegalPackUpdate,
  signCanonical,
  signDeltaManifest,
  signManifest,
  validateLegalPackDirectory,
  type DeltaManifest,
  type LegalPackManifest,
} from "../../praxia-legal-knowledge/src/index.js";

// Le warmup du sidecar de stats fait un COUNT(DISTINCT) long sur le vrai pack →
// mocké ici (le calcul lui-même est testé dans praxia-legal-knowledge).
// buildLegalSearchSqliteFromChunks est également tracé via le mock pour permettre
// d'asserter qu'un palier PRÉBUILD ne le déclenche PAS (Task 3.1 WS3).
const ensureLegalLibraryStatsSidecarMock = vi.hoisted(() => vi.fn(async () => {}));
const buildLegalSearchSqliteFromChunksMock = vi.hoisted(() =>
  vi.fn<Parameters<typeof import("@praxia/legal-knowledge").buildLegalSearchSqliteFromChunks>, Promise<void>>(),
);
vi.mock("@praxia/legal-knowledge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@praxia/legal-knowledge")>();
  // Par défaut, le mock délègue à l'implémentation réelle pour que les tests
  // clientSearchIndex:true continuent de bâtir un vrai SQLite.
  buildLegalSearchSqliteFromChunksMock.mockImplementation(actual.buildLegalSearchSqliteFromChunks);
  return {
    ...actual,
    ensureLegalLibraryStatsSidecar: ensureLegalLibraryStatsSidecarMock,
    buildLegalSearchSqliteFromChunks: buildLegalSearchSqliteFromChunksMock,
  };
});

type LegalPackManagerOptions = Parameters<typeof createLegalPackManager>[0];

// Hermétique : l'espace libre est injecté (1 To) pour ne jamais dépendre du
// disque réel de la machine. Un test peut le surcharger via `options`.
function createHermeticManager(options: LegalPackManagerOptions) {
  return createLegalPackManager({ freeDiskBytes: () => Promise.resolve(1024 ** 4), ...options });
}

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(__dirname, "../../..");

const manifest = {
  packId: "fr-official",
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
  artifacts: [
    {
      path: "chunks.jsonl",
      sha256: "a".repeat(64),
      bytes: 12,
      role: "index",
    },
    {
      path: "search.sqlite",
      sha256: "b".repeat(64),
      bytes: 15,
      role: "index",
    },
  ],
} satisfies LegalPackManifest;

describe("legal-pack-manager", () => {
  it("reports the installed legal pack status for a jurisdiction", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    mkdirSync(activeDir, { recursive: true });
    writeFileSync(
      path.join(activeDir, "install-record.json"),
      JSON.stringify({
        packId: "fr-official",
        jurisdictionId: "FR",
        version: "2026.05.21",
        activeDir,
        installedAt: "2026-05-21T00:00:00.000Z",
        previousVersion: null,
      }),
      "utf8",
    );
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: generateSigningKeys().publicKeyPem,
      fetchJson: async () => {
        throw new Error("status must not fetch remote manifests");
      },
      planLegalPackUpdate,
    });

    await expect(manager.getStatus("FR")).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      packId: "fr-official",
      version: "2026.05.21",
    });
  });

  it("fetches the manifest from a static jurisdiction URL only", async () => {
    const keys = generateSigningKeys();
    const fetchJson = vi.fn(async () => ({
      manifest,
      signature: signManifest(manifest, keys.privateKeyPem),
    }));
    const manager = createHermeticManager({
      dataRoot: mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-")),
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson,
      planLegalPackUpdate,
    });

    await manager.planUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" });

    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(fetchJson).toHaveBeenCalledWith("https://packs.example.test/legal/FR/manifest.json");
    expect(fetchJson.mock.calls[0]?.[0]).not.toContain("0.1.0");
  });

  it("rejects unsigned manifests", async () => {
    const keys = generateSigningKeys();
    const manager = createHermeticManager({
      dataRoot: mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-")),
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({ manifest }),
      planLegalPackUpdate,
    });

    await expect(manager.planUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).rejects.toThrow(
      "legal pack manifest signature is required",
    );
  });

  it("accepts flat repository manifests with a top-level signature", async () => {
    const keys = generateSigningKeys();
    const manager = createHermeticManager({
      dataRoot: mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-")),
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({ ...manifest, signature: signManifest(manifest, keys.privateKeyPem) }),
      planLegalPackUpdate,
    });

    await expect(manager.planUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      action: "install",
      jurisdictionId: "FR",
    });
  });

  it("rejects manifests tampered after signing", async () => {
    const keys = generateSigningKeys();
    const manager = createHermeticManager({
      dataRoot: mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-")),
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: { ...manifest, version: "2026.05.22" },
        signature: signManifest(manifest, keys.privateKeyPem),
      }),
      planLegalPackUpdate,
    });

    await expect(manager.planUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).rejects.toThrow(
      "legal pack signature invalid",
    );
  });

  it("verifies a real clientSearchIndex pack (gzip artifacts with uncompressedSha256/Bytes) using the DEFAULT planner", async () => {
    // Régression : la prod n'injecte PAS planLegalPackUpdate → defaultPlanLegalPackUpdate
    // (parse maison). Les artefacts `.gz` portent uncompressedSha256/uncompressedBytes
    // que le parse jetait → octets canoniques ≠ signataire → « legal pack signature
    // invalid » pour TOUS les packs réels. Ici on signe un manifeste gzip avec la lib
    // partagée et on vérifie via le planner PAR DÉFAUT (aucune injection).
    const keys = generateSigningKeys();
    const gzipManifest = {
      ...manifest,
      clientSearchIndex: true,
      artifacts: [
        { path: "coverage.json", sha256: "a".repeat(64), bytes: 12, role: "metadata" },
        {
          path: "chunks.jsonl.gz",
          sha256: "b".repeat(64),
          bytes: 15,
          role: "index",
          uncompressedSha256: "c".repeat(64),
          uncompressedBytes: 999,
        },
      ],
    } as unknown as LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot: mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-")),
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({ ...gzipManifest, signature: signManifest(gzipManifest, keys.privateKeyPem) }),
      // PAS de planLegalPackUpdate : on exerce le parse/verif DESKTOP réel.
    });

    await expect(
      manager.planUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" }),
    ).resolves.toMatchObject({ action: "install", jurisdictionId: "FR" });
  });

  it("refuses a clientSearchIndex:false (prebuilt-index) pack on a too-old client (minAppVersion gate)", async () => {
    // Garde-fou : un pack v2 (index prébuild, search.sqlite.gz / external-content)
    // que les vieux clients ne savent pas consommer porte un minAppVersion élevé.
    // Le gate du planner PAR DÉFAUT doit le refuser net AVANT toute installation.
    const keys = generateSigningKeys();
    const v2Manifest = {
      ...manifest,
      minAppVersion: "2.0.0",
      clientSearchIndex: false,
      artifacts: [
        { path: "coverage.json", sha256: "a".repeat(64), bytes: 12, role: "metadata" },
        {
          path: "search.sqlite.gz",
          sha256: "b".repeat(64),
          bytes: 15,
          role: "search_index",
          uncompressedSha256: "c".repeat(64),
          uncompressedBytes: 999,
        },
      ],
    } as unknown as LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot: mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-")),
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({ ...v2Manifest, signature: signManifest(v2Manifest, keys.privateKeyPem) }),
      // PAS de planLegalPackUpdate : on exerce le gate DESKTOP réel.
    });

    await expect(
      manager.planUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" }),
    ).rejects.toThrow("legal pack requires app version 2.0.0");
  });

  it("downloads, validates, and activates a signed legal pack", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      fetchBytes: async (url) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      version: "2026.05.21",
    });

    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    expect(existsSync(path.join(activeDir, "manifest.json"))).toBe(true);
    expect(readFileSync(path.join(activeDir, "chunks.jsonl"), "utf8")).toContain("Code civil");
    expect(readFileSync(path.join(activeDir, "manifest.json"), "utf8")).toContain("France - base juridique");
    expect(ensureLegalLibraryStatsSidecarMock).toHaveBeenCalledWith(
      expect.stringContaining("active"),
    );
  });

  it("refuse l'install si le disque ne peut pas contenir l'empreinte décompressée", async () => {
    // Préflight constaté en réel : « 3,6 Go » téléchargés mais ~27 Go installés →
    // disque passé de 37 à 5 Go sans avertissement. Le manager doit refuser AVANT
    // le moindre octet téléchargé (fetchBytes ne doit jamais être appelé).
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = { ...manifest, artifacts: artifactManifestEntries(artifacts) } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({ manifest: signedManifest, signature: signManifest(signedManifest, keys.privateKeyPem) }),
      validateLegalPackDirectory,
      fetchBytes: async () => {
        throw new Error("ne doit pas télécharger");
      },
      freeDiskBytes: async () => 1024,
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).rejects.toThrow(
      "insufficient_disk",
    );
  });

  it("refuse l'install quand l'espace libre injecté est insuffisant", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = { ...manifest, artifacts: artifactManifestEntries(artifacts) } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({ manifest: signedManifest, signature: signManifest(signedManifest, keys.privateKeyPem) }),
      validateLegalPackDirectory,
      fetchBytes: async () => {
        throw new Error("ne doit pas télécharger");
      },
      freeDiskBytes: () => Promise.resolve(1024 ** 3),
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).rejects.toThrow(
      /insufficient_disk/,
    );
  });

  it("attaches the Authorization header from authorizeArtifactDownload to artifact fetches", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const seenHeaders: Array<Record<string, string> | undefined> = [];
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      authorizeArtifactDownload: async () => ({ Authorization: "Bearer test-pack-token" }),
      fetchArtifact: async ({ url, targetPath, headers }) => {
        seenHeaders.push(headers);
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        await writeFile(targetPath, artifact);
        return { sha256: createHash("sha256").update(artifact).digest("hex"), bytes: artifact.byteLength };
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
    });

    expect(seenHeaders.length).toBeGreaterThan(0);
    for (const headers of seenHeaders) {
      expect(headers).toEqual({ Authorization: "Bearer test-pack-token" });
    }
  });

  it("retries an artifact with a FRESH token when the download token expires mid-install (401)", async () => {
    // Reproduit le bug réel : jeton portail de 15 min, pack de ~30 min → 401 au
    // milieu de l'install. Le manager doit re-demander un jeton et réessayer.
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    let tokenIssued = 0;
    const headersSeenOnRetry: Array<Record<string, string> | undefined> = [];
    let failedOnce = false;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      authorizeArtifactDownload: async () => {
        tokenIssued += 1;
        return { Authorization: `Bearer token-${tokenIssued}` };
      },
      fetchArtifact: async ({ url, targetPath, headers, onChunk }) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        // Le DERNIER artefact échoue une fois en 401 (jeton expiré).
        if (artifactPath === "search.sqlite" && !failedOnce) {
          failedOnce = true;
          throw new Error("legal pack artifact fetch failed: 401");
        }
        if (artifactPath === "search.sqlite") headersSeenOnRetry.push(headers);
        await writeFile(targetPath, artifact);
        onChunk?.(artifact.byteLength);
        return { sha256: createHash("sha256").update(artifact).digest("hex"), bytes: artifact.byteLength };
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
    });
    // Un jeton initial + un jeton re-frais après le 401.
    expect(tokenIssued).toBe(2);
    expect(headersSeenOnRetry).toEqual([{ Authorization: "Bearer token-2" }]);
  });

  it("retries a TRUNCATED artifact (clean short stream → sha/bytes mismatch) instead of failing the install", async () => {
    // Reproduit le bug réel : le serveur coupe le stream en fin de fichier sans
    // erreur réseau (download « terminé » mais 7 Mo trop court). La vérif
    // d'intégrité doit déclencher un re-download complet, pas un échec fatal.
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    let tokenIssued = 0;
    let truncatedOnce = false;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      authorizeArtifactDownload: async () => {
        tokenIssued += 1;
        return { Authorization: `Bearer token-${tokenIssued}` };
      },
      fetchArtifact: async ({ url, targetPath, onChunk }) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        // Le DERNIER artefact arrive tronqué UNE fois, sans erreur levée.
        if (artifactPath === "search.sqlite" && !truncatedOnce) {
          truncatedOnce = true;
          const short = artifact.subarray(0, artifact.byteLength - 7);
          await writeFile(targetPath, short);
          onChunk?.(short.byteLength);
          return { sha256: createHash("sha256").update(short).digest("hex"), bytes: short.byteLength };
        }
        await writeFile(targetPath, artifact);
        onChunk?.(artifact.byteLength);
        return { sha256: createHash("sha256").update(artifact).digest("hex"), bytes: artifact.byteLength };
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
    });
    expect(truncatedOnce).toBe(true);
    // Un jeton initial + un jeton re-frais pour le retry d'intégrité.
    expect(tokenIssued).toBe(2);
  });

  it("télécharge depuis le CDN signé quand le portail l'accorde, et RETOMBE SUR L'ORIGINE au retry", async () => {
    // Le portail peut accorder un accès CDN (POP rapide, query signée) en plus
    // du Bearer origine. 1re tentative = CDN ; un échec retryable re-authentifie
    // et passe par l'ORIGINE directe (si le POP est la cause, on ne boucle pas).
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    let tokenIssued = 0;
    const calls: Array<{ url: string; auth: string | undefined }> = [];
    let cdnFailedOnce = false;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      authorizeArtifactDownload: async () => {
        tokenIssued += 1;
        return {
          headers: { Authorization: `Bearer token-${tokenIssued}` },
          cdn: { baseUrl: "https://cdn.example.test", query: "token=sig&expires=99" },
        };
      },
      fetchArtifact: async ({ url, targetPath, headers, onChunk }) => {
        calls.push({ url, auth: headers?.Authorization });
        const artifactPath = url.split("?")[0]!.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        // Le DERNIER artefact échoue UNE fois côté CDN (POP en rade).
        if (artifactPath === "search.sqlite" && url.includes("cdn.example.test") && !cdnFailedOnce) {
          cdnFailedOnce = true;
          throw new Error("legal pack artifact fetch failed: terminated");
        }
        await writeFile(targetPath, artifact);
        onChunk?.(artifact.byteLength);
        return { sha256: createHash("sha256").update(artifact).digest("hex"), bytes: artifact.byteLength };
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
    });

    // 1re tentative de chaque artefact : URL CDN signée, SANS Bearer (le jeton
    // est dans la query) ; jamais l'origine.
    const cdnCalls = calls.filter((c) => c.url.includes("cdn.example.test"));
    expect(cdnCalls.length).toBeGreaterThanOrEqual(2);
    for (const call of cdnCalls) {
      expect(call.url).toMatch(/^https:\/\/cdn\.example\.test\/FR\/[^?]+\?token=sig&expires=99$/);
      expect(call.auth).toBeUndefined();
    }
    // Le SEUL appel à l'origine = le retry de l'artefact en échec CDN, avec un
    // Bearer re-frais.
    const originCalls = calls.filter((c) => c.url.startsWith("https://packs.example.test/"));
    expect(originCalls).toHaveLength(1);
    expect(originCalls[0]!.url).toBe("https://packs.example.test/legal/FR/search.sqlite");
    expect(originCalls[0]!.auth).toBe("Bearer token-2");
    expect(tokenIssued).toBe(2);
  });

  it("reports CONTINUOUS cumulative byte progress across artifacts (onDownloadProgress)", async () => {
    // Sans progression continue, l'UI reste à « 0 % » pendant tout le download
    // multi-Go — la cause racine du « ça ne télécharge pas » perçu.
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const samples: Array<{ bytesDownloaded: number; totalBytes: number; version: string }> = [];
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      fetchBytes: async (url) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
      onDownloadProgress: (p) => samples.push({ ...p }),
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
    });
    expect(samples.length).toBeGreaterThanOrEqual(2);
    const totalBytes = samples[0]!.totalBytes;
    expect(totalBytes).toBeGreaterThan(0);
    // Cumulatif strictement croissant, et se termine au total exact du plan.
    for (let i = 1; i < samples.length; i += 1) {
      expect(samples[i]!.bytesDownloaded).toBeGreaterThan(samples[i - 1]!.bytesDownloaded);
      expect(samples[i]!.totalBytes).toBe(totalBytes);
    }
    expect(samples.at(-1)!.bytesDownloaded).toBe(totalBytes);
    // La version RÉELLE du manifeste accompagne chaque échantillon (affichée dans l'UI).
    for (const sample of samples) expect(sample.version).toBe(signedManifest.version);
  });

  it("émet les phases d'installation (decompress puis index) — la fin d'install n'est plus muette", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = gzippedArtifactBuffers();
    const signedManifest = {
      ...manifest,
      clientSearchIndex: true,
      artifacts: gzippedManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const phases: string[] = [];
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      fetchBytes: async (url) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
      onInstallPhase: (phase) => phases.push(phase),
    });
    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
    });
    expect(phases.indexOf("decompress")).toBeGreaterThanOrEqual(0);
    expect(phases.indexOf("index")).toBeGreaterThan(phases.indexOf("decompress"));
  });

  it("blocks the install when authorizeArtifactDownload rejects (no active license)", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const fetchArtifact = vi.fn(async () => ({ sha256: "x", bytes: 0 }));
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      authorizeArtifactDownload: async () => {
        throw new Error("updates_not_entitled");
      },
      fetchArtifact,
    });

    await expect(
      manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" }),
    ).rejects.toThrow("updates_not_entitled");
    // L'absence de droit DOIT court-circuiter avant tout téléchargement d'artefact.
    expect(fetchArtifact).not.toHaveBeenCalled();
  });

  it("downloads and activates Task 3 browsable pack artifacts", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      fetchBytes: async (url) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      version: "2026.05.21",
    });

    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    expect(readFileSync(path.join(activeDir, "coverage.json"), "utf8")).toContain("France - base juridique");
    expect(readFileSync(path.join(activeDir, "sources.jsonl"), "utf8")).toContain("dila-legifrance-open-data");
    expect(readFileSync(path.join(activeDir, "documents.jsonl"), "utf8")).toContain("LEGIARTI000032040777");
    expect(readFileSync(path.join(activeDir, "toc.jsonl"), "utf8")).toContain("Code civil");
    expect(readFileSync(path.join(activeDir, "chunks.jsonl"), "utf8")).toContain("Code civil");
    expect(readFileSync(path.join(activeDir, "citations.jsonl"), "utf8")).toContain("Code civil, art. 1103");
    expect(readFileSync(path.join(activeDir, "metadata.json"), "utf8")).toContain("France - base juridique");
  });

  it("rejects signed packs that fail canonical tombstone validation", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = tombstonedChunkArtifacts();
    const signedManifest = {
      ...manifest,
      artifacts: [
        ...artifactManifestEntries(artifacts),
        artifactFor("tombstones.jsonl", "metadata", artifacts.get("tombstones.jsonl") ?? Buffer.alloc(0)),
      ],
    } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      fetchBytes: async (url) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).rejects.toThrow(
      "tombstoned document still present in chunks.jsonl",
    );
  });

  it("loads the bundled canonical validator when no test validator is injected", async () => {
    await execFileAsync("pnpm", ["--filter", "@praxia/desktop", "bundle:backend"], {
      cwd: repoRoot,
      timeout: 60_000,
    });
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = tombstonedChunkArtifacts();
    const signedManifest = {
      ...manifest,
      artifacts: [
        ...artifactManifestEntries(artifacts),
        artifactFor("tombstones.jsonl", "metadata", artifacts.get("tombstones.jsonl") ?? Buffer.alloc(0)),
      ],
    } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      fetchBytes: async (url) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).rejects.toThrow(
      "tombstoned document still present in chunks.jsonl",
    );
  }, 60_000);

  it("streams artifact downloads to disk without requiring a full artifact buffer", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const streamedPaths: string[] = [];
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      fetchBytes: async () => {
        throw new Error("fetchBytes must not be required for streaming installs");
      },
      fetchArtifact: async ({ url, targetPath }) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        await mkdir(path.dirname(targetPath), { recursive: true });
        await writeFile(targetPath, artifact);
        streamedPaths.push(artifactPath ?? "");
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      version: "2026.05.21",
    });

    expect(streamedPaths.sort()).toEqual([...artifacts.keys()].sort());
    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    expect(readFileSync(path.join(activeDir, "documents.jsonl"), "utf8")).toContain("LEGIARTI000032040777");
  });

  it("rehashes staged artifacts after custom artifact downloads", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const originalDocuments = artifacts.get("documents.jsonl");
    if (!originalDocuments) throw new Error("documents fixture is missing");
    const tamperedDocuments = Buffer.from(originalDocuments.toString("utf8").replace("Code civil", "Code penal"), "utf8");
    expect(tamperedDocuments.byteLength).toBe(originalDocuments.byteLength);
    const signedManifest = {
      ...manifest,
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory,
      fetchArtifact: async ({ url, targetPath, artifact }) => {
        const artifactPath = url.split("/").at(-1);
        const fixture = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!fixture) throw new Error(`unexpected artifact URL: ${url}`);
        await mkdir(path.dirname(targetPath), { recursive: true });
        await writeFile(targetPath, artifactPath === "documents.jsonl" ? tamperedDocuments : fixture);
        return { sha256: artifact.sha256, bytes: artifact.bytes };
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).rejects.toThrow(
      "legal pack validation failed: sha256 mismatch: documents.jsonl",
    );
  });

  it("reports installed pack coverage from the signed manifest", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    mkdirSync(activeDir, { recursive: true });
    writeFileSync(
      path.join(activeDir, "install-record.json"),
      JSON.stringify({
        packId: "fr-official",
        jurisdictionId: "FR",
        version: "2026.05.21",
        activeDir,
        installedAt: "2026-05-21T00:00:00.000Z",
        previousVersion: null,
      }),
      "utf8",
    );
    writeFileSync(path.join(activeDir, "manifest.json"), JSON.stringify(manifest), "utf8");
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: generateSigningKeys().publicKeyPem,
      fetchJson: async () => {
        throw new Error("status must not fetch remote manifests");
      },
      planLegalPackUpdate,
    });

    await expect(manager.getStatus("FR")).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      coverage: {
        label: "France - base juridique de test",
        sourceKinds: ["statute"],
      },
      generatedAt: "2026-05-21T00:00:00.000Z",
      sourceSnapshot: [
        {
          sourceId: "legifrance",
          checkedAt: "2026-05-21T00:00:00.000Z",
        },
      ],
    });
  });

  // Régression : le pack FR tiered (2026.06.19+) déclare des sourceKinds
  // "convention" (KALI) et "constit" (Conseil constitutionnel) dans coverage.
  // Le validateur main expectSourceKind avait une allowlist figée à 4 valeurs →
  // l'install/getStatus throw "coverage.sourceKinds is invalid". Doit accepter les 6.
  it("accepte les sourceKinds convention + constit (pack FR tiered)", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    mkdirSync(activeDir, { recursive: true });
    writeFileSync(
      path.join(activeDir, "install-record.json"),
      JSON.stringify({
        packId: "fr-official",
        jurisdictionId: "FR",
        version: "2026.06.19",
        activeDir,
        installedAt: "2026-06-19T00:00:00.000Z",
        previousVersion: null,
      }),
      "utf8",
    );
    const tieredManifest = {
      ...manifest,
      version: "2026.06.19",
      coverage: {
        ...manifest.coverage,
        sourceKinds: ["statute", "regulation", "convention", "constit"],
      },
    } satisfies LegalPackManifest;
    writeFileSync(path.join(activeDir, "manifest.json"), JSON.stringify(tieredManifest), "utf8");
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: generateSigningKeys().publicKeyPem,
      fetchJson: async () => {
        throw new Error("status must not fetch remote manifests");
      },
      planLegalPackUpdate,
    });

    await expect(manager.getStatus("FR")).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      coverage: {
        sourceKinds: ["statute", "regulation", "convention", "constit"],
      },
    });
  });

  it("préserve un palier jurisprudence INCHANGÉ lors d'une MAJ du Cœur (pas de re-téléchargement)", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();

    // Pack tiered DÉJÀ installé : Cœur 2026.06.19 + palier jurisprudence 2026.06.19.
    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    const tierDir = path.join(activeDir, "jurisprudence");
    mkdirSync(tierDir, { recursive: true });
    writeFileSync(
      path.join(activeDir, "install-record.json"),
      JSON.stringify({
        packId: "fr-official",
        jurisdictionId: "FR",
        version: "2026.06.19",
        activeDir,
        installedAt: "2026-06-19T00:00:00.000Z",
        previousVersion: null,
      }),
      "utf8",
    );
    writeFileSync(
      path.join(activeDir, "manifest.json"),
      JSON.stringify({ ...manifest, version: "2026.06.19" }),
      "utf8",
    );
    // Le palier installé porte son propre install-record (version) + un marqueur
    // qui DOIT survivre à la MAJ du Cœur.
    writeFileSync(
      path.join(tierDir, "install-record.json"),
      JSON.stringify({ tier: "case_law", version: "2026.06.19", installedAt: "2026-06-19T00:00:00.000Z" }),
      "utf8",
    );
    writeFileSync(path.join(tierDir, "marker.txt"), "jurisprudence 2026.06.19 — survit", "utf8");

    // MAJ du Cœur vers 2026.06.21, déclarant le palier jurisprudence (raw JSON).
    const artifacts = task3ArtifactBuffers();
    const newCore = {
      ...manifest,
      version: "2026.06.21",
      additionalTiers: [{ tier: "case_law", path: "jurisprudence" }],
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({ manifest: newCore, signature: signManifest(newCore, keys.privateKeyPem) }),
      validateLegalPackDirectory,
      fetchBytes: async (url) => {
        const name = url.split("/").at(-1);
        const buf = name ? artifacts.get(name) : undefined;
        if (!buf) throw new Error(`unexpected artifact URL: ${url}`);
        return buf;
      },
    });

    await expect(
      manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" }),
    ).resolves.toMatchObject({ status: "installed", version: "2026.06.21" });

    // Le Cœur a avancé…
    expect(JSON.parse(readFileSync(path.join(activeDir, "manifest.json"), "utf8")).version).toBe(
      "2026.06.21",
    );
    // …ET le palier jurisprudence 2026.06.19 a été CONSERVÉ (pas re-téléchargé).
    expect(existsSync(path.join(tierDir, "install-record.json"))).toBe(true);
    expect(readFileSync(path.join(tierDir, "marker.txt"), "utf8")).toContain("survit");
    expect(JSON.parse(readFileSync(path.join(tierDir, "install-record.json"), "utf8")).version).toBe(
      "2026.06.19",
    );
  });
});

describe("legal-pack-manager delta updates", () => {
  it("applies a delta and skips downloading full artifacts when a verified delta path exists", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    installLocalPack(dataRoot, "2026.06.01");

    const targetManifest = {
      ...manifest,
      version: "2026.06.02",
      generatedAt: "2026-06-02T00:00:00.000Z",
      artifacts: fullArtifactEntries(),
    } satisfies LegalPackManifest;
    const deltaPath = "delta/2026.06.01-2026.06.02";
    const deltaArtifacts = deltaArtifactBuffers();
    const deltaManifest = buildDeltaManifest(deltaPath, deltaArtifacts);
    const deltaSignedJson = {
      manifest: deltaManifest,
      signature: signDeltaManifest(deltaManifest, keys.privateKeyPem),
    };
    const deltaIndex = {
      deltas: [{ fromVersion: "2026.06.01", toVersion: "2026.06.02", path: deltaPath }],
    };

    const fetchArtifact = vi.fn(async ({ url, targetPath }: { url: string; targetPath: string }) => {
      const fileName = url.split("/").at(-1) ?? "";
      const buffer = deltaArtifacts.get(fileName);
      if (!buffer) throw new Error(`unexpected artifact URL: ${url}`);
      await mkdir(path.dirname(targetPath), { recursive: true });
      await writeFile(targetPath, buffer);
      return { sha256: sha256Hex(buffer), bytes: buffer.byteLength };
    });

    const applyDelta = vi.fn(async (input: { deltaDir: string; toVersion: string; jurisdictionId: string }) => {
      // The delta artifacts must already be on disk before applyDelta is invoked.
      expect(existsSync(path.join(input.deltaDir, "documents.jsonl"))).toBe(true);
      expect(existsSync(path.join(input.deltaDir, "chunks.jsonl"))).toBe(true);
      return {
        jurisdictionId: input.jurisdictionId,
        version: input.toVersion,
        previousVersion: "2026.06.01",
        activeDir: path.join(dataRoot, "legal-knowledge", "active", "FR"),
      };
    });

    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async (url) => {
        if (url.endsWith("/manifest.json")) {
          return { manifest: targetManifest, signature: signManifest(targetManifest, keys.privateKeyPem) };
        }
        if (url.endsWith("/delta/index.signed.json")) {
          return { index: deltaIndex, signature: signCanonical(deltaIndex, keys.privateKeyPem) };
        }
        if (url.endsWith("/manifest.signed.json")) return deltaSignedJson;
        throw new Error(`unexpected json URL: ${url}`);
      },
      planLegalPackUpdate,
      fetchArtifact,
      applyDelta,
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      version: "2026.06.02",
      previousVersion: "2026.06.01",
    });

    expect(applyDelta).toHaveBeenCalledTimes(1);
    // ONLY delta artifacts were downloaded — never the full search.sqlite/documents.jsonl.
    const downloadedNames = fetchArtifact.mock.calls.map((call) => call[0].url.split("/").at(-1));
    expect(downloadedNames.sort()).toEqual([...deltaArtifacts.keys()].sort());
    expect(downloadedNames).not.toContain("search.sqlite");
    expect(applyDelta.mock.calls[0]?.[0]).toMatchObject({
      jurisdictionId: "FR",
      toVersion: "2026.06.02",
      manifest: targetManifest,
    });
  });

  it("falls back to the full download path when no delta index exists (404)", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    installLocalPack(dataRoot, "2026.06.01");

    const fullArtifacts = task3ArtifactBuffers();
    const targetManifest = {
      ...manifest,
      version: "2026.06.02",
      generatedAt: "2026-06-02T00:00:00.000Z",
      artifacts: artifactManifestEntries(fullArtifacts),
    } satisfies LegalPackManifest;

    const applyDelta = vi.fn();
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async (url) => {
        if (url.endsWith("/manifest.json")) {
          return { manifest: targetManifest, signature: signManifest(targetManifest, keys.privateKeyPem) };
        }
        if (url.endsWith("/delta/index.json")) throw new Error("legal pack manifest fetch failed: 404");
        throw new Error(`unexpected json URL: ${url}`);
      },
      planLegalPackUpdate,
      validateLegalPackDirectory,
      fetchBytes: async (url) => {
        const fileName = url.split("/").at(-1);
        const artifact = fileName ? fullArtifacts.get(fileName) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
      applyDelta,
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      version: "2026.06.02",
    });

    expect(applyDelta).not.toHaveBeenCalled();
    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    expect(readFileSync(path.join(activeDir, "documents.jsonl"), "utf8")).toContain("LEGIARTI000032040777");
  });

  it("falls back to the full download path when the delta manifest signature is invalid", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const otherKeys = generateSigningKeys();
    installLocalPack(dataRoot, "2026.06.01");

    const fullArtifacts = task3ArtifactBuffers();
    const targetManifest = {
      ...manifest,
      version: "2026.06.02",
      generatedAt: "2026-06-02T00:00:00.000Z",
      artifacts: artifactManifestEntries(fullArtifacts),
    } satisfies LegalPackManifest;
    const deltaPath = "delta/2026.06.01-2026.06.02";
    const deltaArtifacts = deltaArtifactBuffers();
    const deltaManifest = buildDeltaManifest(deltaPath, deltaArtifacts);
    // Sign the delta manifest with a DIFFERENT key → signature must not verify.
    const deltaSignedJson = {
      manifest: deltaManifest,
      signature: signDeltaManifest(deltaManifest, otherKeys.privateKeyPem),
    };
    const deltaIndex = {
      deltas: [{ fromVersion: "2026.06.01", toVersion: "2026.06.02", path: deltaPath }],
    };

    const applyDelta = vi.fn();
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async (url) => {
        if (url.endsWith("/manifest.json")) {
          return { manifest: targetManifest, signature: signManifest(targetManifest, keys.privateKeyPem) };
        }
        if (url.endsWith("/delta/index.signed.json")) {
          return { index: deltaIndex, signature: signCanonical(deltaIndex, keys.privateKeyPem) };
        }
        if (url.endsWith("/manifest.signed.json")) return deltaSignedJson;
        throw new Error(`unexpected json URL: ${url}`);
      },
      planLegalPackUpdate,
      validateLegalPackDirectory,
      fetchBytes: async (url) => {
        const fileName = url.split("/").at(-1);
        const artifact = fileName ? fullArtifacts.get(fileName) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
      applyDelta,
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      version: "2026.06.02",
    });

    expect(applyDelta).not.toHaveBeenCalled();
    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    expect(readFileSync(path.join(activeDir, "documents.jsonl"), "utf8")).toContain("LEGIARTI000032040777");
  });
});

describe("legal-pack-manager gzip + client-side search index", () => {
  // Permissive validator: Task 5/6 behaviour (gunzip + FTS build) is isolated
  // from the canonical .gz/search.sqlite contract, which is a separately-tracked
  // concern. The manager still verifies every artifact's sha256 (on the COMPRESSED
  // bytes) before this stub runs.
  const passingValidator = async () => ({ valid: true, errors: [] });

  it("gunzips downloaded .gz artifacts to plain files and removes the .gz", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = gzippedArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: gzippedManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory: passingValidator,
      fetchBytes: async (url) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      version: "2026.05.21",
    });

    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    // The .gz is gone and the plain decompressed file is present with original content.
    expect(existsSync(path.join(activeDir, "documents.jsonl.gz"))).toBe(false);
    expect(existsSync(path.join(activeDir, "chunks.jsonl.gz"))).toBe(false);
    expect(readFileSync(path.join(activeDir, "documents.jsonl"), "utf8")).toContain("LEGIARTI000032040777");
    expect(readFileSync(path.join(activeDir, "chunks.jsonl"), "utf8")).toContain("Code civil");
    // Plain (non-gzipped) artifacts are left untouched.
    expect(readFileSync(path.join(activeDir, "coverage.json"), "utf8")).toContain("France - base juridique");
  });

  it("builds search.sqlite client-side from chunks.jsonl when clientSearchIndex is true", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = gzippedArtifactBuffers();
    const signedManifest = {
      ...manifest,
      clientSearchIndex: true,
      artifacts: gzippedManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory: passingValidator,
      fetchBytes: async (url) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
    });

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      version: "2026.05.21",
    });

    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    const sqlitePath = path.join(activeDir, "search.sqlite");
    expect(existsSync(sqlitePath)).toBe(true);
    const db = new Database(sqlitePath, { readonly: true, fileMustExist: true });
    // Index external-content : documentId vit dans la table de contenu
    // `legal_chunks` (la vtable FTS n'indexe que title/citation/text). On le
    // relit par JOIN sur le rowid — exactement comme le lecteur runtime.
    const hit = db
      .prepare(
        "SELECT c.documentId AS documentId FROM legal_chunks_fts f JOIN legal_chunks c ON c.rowid = f.rowid WHERE legal_chunks_fts MATCH ?",
      )
      .get("contrats") as { documentId: string } | undefined;
    db.close();
    expect(hit?.documentId).toBe("dila-legi-LEGIARTI000032040777");
  });

  it("does not build search.sqlite when clientSearchIndex is absent", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const keys = generateSigningKeys();
    const artifacts = gzippedArtifactBuffers();
    const signedManifest = {
      ...manifest,
      artifacts: gzippedManifestEntries(artifacts),
    } satisfies LegalPackManifest;
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory: passingValidator,
      fetchBytes: async (url) => {
        const artifactPath = url.split("/").at(-1);
        const artifact = artifactPath ? artifacts.get(artifactPath) : undefined;
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
    });

    await manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" });

    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    expect(existsSync(path.join(activeDir, "search.sqlite"))).toBe(false);
  });
});

describe("legal-pack-manager sharded packs (shards/documents + shards/chunks)", () => {
  // Même isolation que le bloc gzip ci-dessus : le manager vérifie déjà chaque
  // sha256 compressé avant ce stub, le contrat canonique est testé à part.
  const passingValidator = async () => ({ valid: true, errors: [] });

  // Blocs content-addressed dans l'ORDRE DU MANIFEST (= ordre de concaténation).
  // Le 2e bloc documents ne finit volontairement PAS par \n : le client doit
  // être défensif et insérer le séparateur de ligne manquant.
  const docBlocks = [
    { path: "shards/documents/legi-00-aaaaaaaaaaaa.jsonl.gz", plain: '{"id":"doc-legi-00"}\n' },
    { path: "shards/documents/legi-01-bbbbbbbbbbbb.jsonl.gz", plain: '{"id":"doc-legi-01"}' },
    { path: "shards/documents/judilibre-cccccccccccc.jsonl.gz", plain: '{"id":"doc-judilibre"}\n' },
  ] as const;
  const chunkBlocks = [
    { path: "shards/chunks/legi-00-dddddddddddd.jsonl.gz", plain: '{"id":"chunk-legi-00","documentId":"doc-legi-00","text":"loi"}\n' },
    { path: "shards/chunks/judilibre-eeeeeeeeeeee.jsonl.gz", plain: '{"id":"chunk-judilibre","documentId":"doc-judilibre","text":"arrêt"}\n' },
  ] as const;

  function shardedArtifactBuffers(): Map<string, Buffer> {
    const buffers = new Map<string, Buffer>();
    const base = gzippedArtifactBuffers();
    for (const [name, buffer] of base) {
      if (name === "documents.jsonl.gz" || name === "chunks.jsonl.gz") continue;
      buffers.set(name, buffer);
    }
    for (const block of [...docBlocks, ...chunkBlocks]) {
      buffers.set(block.path, gzipSync(Buffer.from(block.plain, "utf8")));
    }
    return buffers;
  }

  function shardedManifestEntries(buffers: ReadonlyMap<string, Buffer>): LegalPackManifest["artifacts"] {
    const roles: Record<string, LegalPackManifest["artifacts"][number]["role"]> = {
      "coverage.json": "metadata",
      "sources.jsonl": "metadata",
      "toc.jsonl.gz": "toc",
      "citations.jsonl.gz": "citations",
      "metadata.json": "metadata",
    };
    for (const block of docBlocks) roles[block.path] = "documents";
    for (const block of chunkBlocks) roles[block.path] = "index";
    return [...buffers.entries()].map(([artifactPath, buffer]) =>
      artifactFor(artifactPath, roles[artifactPath] ?? "metadata", buffer),
    );
  }

  function createShardedManager(dataRoot: string) {
    const keys = generateSigningKeys();
    const buffers = shardedArtifactBuffers();
    const signedManifest = {
      ...manifest,
      clientSearchIndex: true,
      artifacts: shardedManifestEntries(buffers),
    } satisfies LegalPackManifest;
    return createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      fetchJson: async () => ({
        manifest: signedManifest,
        signature: signManifest(signedManifest, keys.privateKeyPem),
      }),
      validateLegalPackDirectory: passingValidator,
      fetchBytes: async (url) => {
        // Les paths shardés contiennent des sous-répertoires : on matche le
        // suffixe de l'URL contre le path relatif du manifest.
        const relative = url.replace("https://packs.example.test/legal/FR/", "");
        const artifact = buffers.get(decodeURIComponent(relative).replace(/^\/+/, ""));
        if (!artifact) throw new Error(`unexpected artifact URL: ${url}`);
        return artifact;
      },
    });
  }

  it("concatène les blocs documents/chunks dans l'ordre du manifest et supprime .gz + shards/", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const manager = createShardedManager(dataRoot);

    await expect(manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).resolves.toMatchObject({
      status: "installed",
      jurisdictionId: "FR",
      version: "2026.05.21",
    });

    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    // documents.jsonl = concat ordonnée des 3 blocs, avec le \n manquant inséré
    // entre le bloc 2 (sans \n final) et le bloc 3.
    expect(readFileSync(path.join(activeDir, "documents.jsonl"), "utf8")).toBe(
      `${docBlocks[0].plain}${docBlocks[1].plain}\n${docBlocks[2].plain}`,
    );
    expect(readFileSync(path.join(activeDir, "chunks.jsonl"), "utf8")).toBe(
      `${chunkBlocks[0].plain}${chunkBlocks[1].plain}`,
    );
    // Les mono-artefacts gardent le comportement actuel.
    expect(readFileSync(path.join(activeDir, "toc.jsonl"), "utf8")).toContain("toc-code-civil");
    expect(readFileSync(path.join(activeDir, "citations.jsonl"), "utf8")).toContain("LEGIARTI000032040777");
    // Plus aucun .gz ni répertoire shards/ après installation.
    for (const block of [...docBlocks, ...chunkBlocks]) {
      expect(existsSync(path.join(activeDir, block.path))).toBe(false);
    }
    expect(existsSync(path.join(activeDir, "shards"))).toBe(false);
    expect(existsSync(path.join(activeDir, "toc.jsonl.gz"))).toBe(false);
  });

  it("construit search.sqlite depuis le chunks.jsonl concaténé (clientSearchIndex)", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-"));
    const manager = createShardedManager(dataRoot);
    await manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" });
    const sqlitePath = path.join(dataRoot, "legal-knowledge", "active", "FR", "search.sqlite");
    expect(existsSync(sqlitePath)).toBe(true);
  });

  it("bloc listé au manifest mais absent sur disque → erreur claire, pas de fichier plat partiel", async () => {
    const stagingDir = mkdtempSync(path.join(tmpdir(), "praxia-legal-staging-"));
    mkdirSync(path.join(stagingDir, "shards", "documents"), { recursive: true });
    // Seuls les blocs 1 et 3 sont sur disque ; le bloc 2 (legi-01) manque.
    for (const block of [docBlocks[0], docBlocks[2]]) {
      writeFileSync(path.join(stagingDir, block.path), gzipSync(Buffer.from(block.plain, "utf8")));
    }
    const shardedManifest = {
      ...manifest,
      artifacts: docBlocks.map((block) =>
        artifactFor(block.path, "documents", gzipSync(Buffer.from(block.plain, "utf8"))),
      ),
    } satisfies LegalPackManifest;

    await expect(decompressGzArtifacts(stagingDir, shardedManifest)).rejects.toThrow(
      "legal pack artifact missing on disk: shards/documents/legi-01-bbbbbbbbbbbb.jsonl.gz",
    );
    // Aucun documents.jsonl partiel laissé derrière.
    expect(existsSync(path.join(stagingDir, "documents.jsonl"))).toBe(false);
  });

  it("ne colle JAMAIS de \\n à un artefact BINAIRE (search.sqlite.gz / search_index)", async () => {
    // Régression : appendGunzipped ajoutait inconditionnellement un séparateur
    // de ligne JSONL si le dernier octet décompressé n'était pas 0x0a. Pour un
    // index FTS prébuild (binaire SQLite, qui ne finit jamais par 0x0a) cela
    // ajoutait 1 octet → le fichier décompressé ne correspondait plus à
    // uncompressedSha256/uncompressedBytes du manifest → la gate d'intégrité
    // runtime rejetait le pack. Le séparateur ne doit s'appliquer QU'AUX *.jsonl.
    const stagingDir = mkdtempSync(path.join(tmpdir(), "praxia-legal-staging-"));
    const binary = Buffer.from([0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x00, 0x01, 0xff]);
    expect(binary[binary.length - 1]).not.toBe(0x0a);
    const gz = gzipSync(binary);
    writeFileSync(path.join(stagingDir, "search.sqlite.gz"), gz);
    const binaryManifest = {
      ...manifest,
      clientSearchIndex: false,
      artifacts: [artifactFor("search.sqlite.gz", "search_index", gz)],
    } satisfies LegalPackManifest;

    await decompressGzArtifacts(stagingDir, binaryManifest);

    const out = readFileSync(path.join(stagingDir, "search.sqlite"));
    expect(out.byteLength).toBe(binary.byteLength); // aucun octet en trop
    expect(out.equals(binary)).toBe(true); // octet-identique à l'entrée
    expect(existsSync(path.join(stagingDir, "search.sqlite.gz"))).toBe(false);
  });
});

function installLocalPack(dataRoot: string, version: string): void {
  const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
  mkdirSync(activeDir, { recursive: true });
  writeFileSync(
    path.join(activeDir, "install-record.json"),
    JSON.stringify({
      packId: "fr-official",
      jurisdictionId: "FR",
      version,
      activeDir,
      installedAt: "2026-06-01T00:00:00.000Z",
      previousVersion: null,
    }),
    "utf8",
  );
  writeFileSync(path.join(activeDir, "manifest.json"), JSON.stringify({ ...manifest, version }), "utf8");
}

function fullArtifactEntries(): LegalPackManifest["artifacts"] {
  return [
    { path: "documents.jsonl", sha256: "1".repeat(64), bytes: 10, role: "documents" },
    { path: "search.sqlite", sha256: "2".repeat(64), bytes: 10, role: "index" },
  ];
}

function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

function deltaArtifactBuffers(): Map<string, Buffer> {
  return new Map([
    ["documents.jsonl", Buffer.from(`${JSON.stringify({ id: "doc-new" })}\n`, "utf8")],
    [
      "chunks.jsonl",
      Buffer.from(`${JSON.stringify({ id: "chunk-new", documentId: "doc-new", text: "nouveau" })}\n`, "utf8"),
    ],
    ["citations.jsonl", Buffer.from(`${JSON.stringify({ id: "cite-new", documentId: "doc-new" })}\n`, "utf8")],
    ["tombstones.jsonl", Buffer.from(`${JSON.stringify({ documentId: "doc-old" })}\n`, "utf8")],
  ]);
}

function buildDeltaManifest(deltaPath: string, artifacts: ReadonlyMap<string, Buffer>): DeltaManifest {
  void deltaPath;
  const roles: Record<string, string> = {
    "documents.jsonl": "documents",
    "chunks.jsonl": "index",
    "citations.jsonl": "citations",
    "tombstones.jsonl": "metadata",
  };
  return {
    packId: "fr-official",
    jurisdictionId: "FR",
    fromVersion: "2026.06.01",
    toVersion: "2026.06.02",
    generatedAt: "2026-06-02T00:00:00.000Z",
    addedCount: 1,
    updatedCount: 0,
    removedCount: 1,
    artifacts: [...artifacts.entries()].map(([artifactPath, buffer]) => ({
      path: artifactPath,
      sha256: sha256Hex(buffer),
      bytes: buffer.byteLength,
      role: roles[artifactPath] ?? "metadata",
    })),
  };
}

function generateSigningKeys(): { privateKeyPem: string; publicKeyPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return {
    privateKeyPem: privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
    publicKeyPem: publicKey.export({ format: "pem", type: "spki" }).toString(),
  };
}

function artifactFor(
  artifactPath: string,
  role: LegalPackManifest["artifacts"][number]["role"],
  content: Buffer,
): LegalPackManifest["artifacts"][number] {
  return {
    path: artifactPath,
    sha256: createHash("sha256").update(content).digest("hex"),
    bytes: content.byteLength,
    role,
  };
}

function artifactManifestEntries(artifacts: ReadonlyMap<string, Buffer>): LegalPackManifest["artifacts"] {
  return [
    artifactFor("coverage.json", "metadata", artifacts.get("coverage.json") ?? Buffer.alloc(0)),
    artifactFor("sources.jsonl", "metadata", artifacts.get("sources.jsonl") ?? Buffer.alloc(0)),
    artifactFor("toc.jsonl", "toc", artifacts.get("toc.jsonl") ?? Buffer.alloc(0)),
    artifactFor("documents.jsonl", "documents", artifacts.get("documents.jsonl") ?? Buffer.alloc(0)),
    artifactFor("chunks.jsonl", "index", artifacts.get("chunks.jsonl") ?? Buffer.alloc(0)),
    artifactFor("search.sqlite", "index", artifacts.get("search.sqlite") ?? Buffer.alloc(0)),
    artifactFor("citations.jsonl", "citations", artifacts.get("citations.jsonl") ?? Buffer.alloc(0)),
    artifactFor("metadata.json", "metadata", artifacts.get("metadata.json") ?? Buffer.alloc(0)),
  ];
}

/**
 * Pack artifacts in the new distribution shape: the four large artifacts are
 * gzip-compressed (documents/chunks/toc/citations → .jsonl.gz) and there is NO
 * bundled search.sqlite. coverage.json / sources.jsonl / metadata.json stay plain.
 * The chunk row carries every FTS column (null for optional ones) so the
 * client-side index build can bind each value.
 */
function gzippedArtifactBuffers(): Map<string, Buffer> {
  const coverage = {
    label: "France - base juridique de test",
    canonicalNotice: "Verifier la source officielle avant tout acte.",
    jurisdictions: ["FR"],
    sourceKinds: ["statute"],
  };
  const document = {
    id: "dila-legi-LEGIARTI000032040777",
    jurisdictionId: "FR",
    sourceId: "dila-legifrance-open-data",
    sourceKind: "statute",
    title: "Code civil - Article 1103",
    citation: "Code civil, art. 1103",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040777",
    parentPath: ["Code civil"],
    text: "Les contrats legalement formes tiennent lieu de loi.",
  };
  const chunk = {
    id: "dila-legi-LEGIARTI000032040777-0001",
    documentId: "dila-legi-LEGIARTI000032040777",
    title: "Code civil - Article 1103",
    sourceId: "dila-legifrance-open-data",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation: "Code civil, art. 1103",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040777",
    language: "fr",
    effectiveDate: null,
    updatedAt: "2026-05-21T00:00:00.000Z",
    codeTitle: "Code civil",
    articleNumber: "1103",
    decisionNumber: null,
    text: "Les contrats legalement formes tiennent lieu de loi.",
  };
  return new Map([
    ["coverage.json", Buffer.from(JSON.stringify(coverage, null, 2), "utf8")],
    [
      "sources.jsonl",
      Buffer.from(
        `${JSON.stringify({
          jurisdictionId: "FR",
          sourceId: "dila-legifrance-open-data",
          trust: "official",
          upstreamVersion: "fixture-1",
          checkedAt: "2026-05-21T00:00:00.000Z",
          sourceKinds: ["statute"],
        })}\n`,
        "utf8",
      ),
    ],
    [
      "toc.jsonl.gz",
      gzipSync(
        Buffer.from(
          `${JSON.stringify({
            id: "toc-code-civil",
            jurisdictionId: "FR",
            title: "Code civil",
            path: ["Code civil"],
            parentPath: [],
            depth: 1,
          })}\n`,
          "utf8",
        ),
      ),
    ],
    ["documents.jsonl.gz", gzipSync(Buffer.from(`${JSON.stringify(document)}\n`, "utf8"))],
    ["chunks.jsonl.gz", gzipSync(Buffer.from(`${JSON.stringify(chunk)}\n`, "utf8"))],
    [
      "citations.jsonl.gz",
      gzipSync(
        Buffer.from(
          `${JSON.stringify({
            id: "dila-legi-LEGIARTI000032040777",
            documentId: "dila-legi-LEGIARTI000032040777",
            label: "Code civil, art. 1103",
            url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040777",
          })}\n`,
          "utf8",
        ),
      ),
    ],
    [
      "metadata.json",
      Buffer.from(
        JSON.stringify(
          {
            coverage,
            generatedAt: "2026-05-21T00:00:00.000Z",
            sources: [{ sourceId: "dila-legifrance-open-data" }],
          },
          null,
          2,
        ),
        "utf8",
      ),
    ],
  ]);
}

/**
 * Manifest entries for the gzipped pack shape: each map key maps to its sha256/
 * bytes (computed over the COMPRESSED bytes for .gz artifacts — the manifest sha
 * stays the tamper-proof compressed hash) with the role the builder assigns.
 */
function gzippedManifestEntries(artifacts: ReadonlyMap<string, Buffer>): LegalPackManifest["artifacts"] {
  const roles: Record<string, LegalPackManifest["artifacts"][number]["role"]> = {
    "coverage.json": "metadata",
    "sources.jsonl": "metadata",
    "toc.jsonl.gz": "toc",
    "documents.jsonl.gz": "documents",
    "chunks.jsonl.gz": "index",
    "citations.jsonl.gz": "citations",
    "metadata.json": "metadata",
  };
  return [...artifacts.entries()].map(([artifactPath, buffer]) =>
    artifactFor(artifactPath, roles[artifactPath] ?? "metadata", buffer),
  );
}

function tombstonedChunkArtifacts(): Map<string, Buffer> {
  const artifacts = task3ArtifactBuffers();
  artifacts.set(
    "tombstones.jsonl",
    Buffer.from(
      `${JSON.stringify({
        id: "dila-legi-DELETED",
        documentId: "dila-legi-DELETED",
        jurisdictionId: "FR",
        sourceId: "legifrance",
        sourceKind: "statute",
        upstreamId: "DELETED",
        reason: "fixture_deleted",
        checkedAt: "2026-05-21T00:00:00.000Z",
      })}\n`,
      "utf8",
    ),
  );
  artifacts.set(
    "chunks.jsonl",
    Buffer.concat([
      artifacts.get("chunks.jsonl") ?? Buffer.alloc(0),
      Buffer.from(`${JSON.stringify({ id: "deleted-0001", documentId: "dila-legi-DELETED" })}\n`, "utf8"),
    ]),
  );
  return artifacts;
}

function task3ArtifactBuffers(): Map<string, Buffer> {
  const coverage = {
    label: "France - base juridique de test",
    canonicalNotice: "Verifier la source officielle avant tout acte.",
    jurisdictions: ["FR"],
    sourceKinds: ["statute"],
  };
  const document = {
    id: "dila-legi-LEGIARTI000032040777",
    jurisdictionId: "FR",
    sourceId: "dila-legifrance-open-data",
    sourceKind: "statute",
    title: "Code civil - Article 1103",
    citation: "Code civil, art. 1103",
    url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040777",
    parentPath: ["Code civil"],
    text: "Les contrats legalement formes tiennent lieu de loi.",
  };
  return new Map([
    ["coverage.json", Buffer.from(JSON.stringify(coverage, null, 2), "utf8")],
    [
      "sources.jsonl",
      Buffer.from(
        `${JSON.stringify({
          jurisdictionId: "FR",
          sourceId: "dila-legifrance-open-data",
          trust: "official",
          upstreamVersion: "fixture-1",
          checkedAt: "2026-05-21T00:00:00.000Z",
          sourceKinds: ["statute"],
        })}\n`,
        "utf8",
      ),
    ],
    [
      "toc.jsonl",
      Buffer.from(
        `${JSON.stringify({
          id: "toc-code-civil",
          jurisdictionId: "FR",
          title: "Code civil",
          path: ["Code civil"],
          parentPath: [],
          depth: 1,
        })}\n`,
        "utf8",
      ),
    ],
    ["documents.jsonl", Buffer.from(`${JSON.stringify(document)}\n`, "utf8")],
    [
      "chunks.jsonl",
      Buffer.from(
        `${JSON.stringify({
          id: "dila-legi-LEGIARTI000032040777-0001",
          documentId: "dila-legi-LEGIARTI000032040777",
          title: "Code civil - Article 1103",
          sourceId: "dila-legifrance-open-data",
          jurisdictionId: "FR",
          citation: "Code civil, art. 1103",
          url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040777",
          text: "Les contrats legalement formes tiennent lieu de loi.",
        })}\n`,
        "utf8",
      ),
    ],
    [
      "search.sqlite",
      Buffer.from("sqlite fixture\n", "utf8"),
    ],
    [
      "citations.jsonl",
      Buffer.from(
        `${JSON.stringify({
          id: "dila-legi-LEGIARTI000032040777",
          documentId: "dila-legi-LEGIARTI000032040777",
          label: "Code civil, art. 1103",
          url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040777",
        })}\n`,
        "utf8",
      ),
    ],
    [
      "metadata.json",
      Buffer.from(
        JSON.stringify(
          {
            coverage,
            generatedAt: "2026-05-21T00:00:00.000Z",
            sources: [{ sourceId: "dila-legifrance-open-data" }],
          },
          null,
          2,
        ),
        "utf8",
      ),
    ],
  ]);
}

describe("legal-pack-manager — paliers additionnels (jurisprudence en fond)", () => {
  const passingValidator = async () => ({ valid: true, errors: [] });
  const TIER_ROLES: Record<string, LegalPackManifest["artifacts"][number]["role"]> = {
    "search.sqlite.gz": "search_index",
    "documents.jsonl.gz": "documents",
    "toc.jsonl.gz": "toc",
    "chunks.jsonl.gz": "index",
    "citations.jsonl": "citations",
    "coverage.json": "metadata",
    "sources.jsonl": "metadata",
    "metadata.json": "metadata",
  };

  function buildJurisprudencePack(version: string, privateKeyPem: string) {
    const coverage = {
      label: "France — jurisprudence",
      canonicalNotice: "Verifier la source officielle avant tout acte.",
      jurisdictions: ["FR"],
      sourceKinds: ["case_law"],
    };
    const buffers = new Map<string, Buffer>([
      ["search.sqlite.gz", gzipSync(Buffer.from("INDEX-BINAIRE-jurisprudence-ÿ"))],
      ["documents.jsonl.gz", gzipSync(Buffer.from('{"id":"jp-1"}\n', "utf8"))],
      ["toc.jsonl.gz", gzipSync(Buffer.from('{"id":"toc-jp"}\n', "utf8"))],
      ["chunks.jsonl.gz", gzipSync(Buffer.from('{"id":"jp-1-0001","documentId":"jp-1","text":"arret"}\n', "utf8"))],
      ["citations.jsonl", Buffer.from('{"id":"jp-1","documentId":"jp-1"}\n', "utf8")],
      ["coverage.json", Buffer.from(JSON.stringify(coverage), "utf8")],
      ["sources.jsonl", Buffer.from('{"jurisdictionId":"FR","sourceId":"jade"}\n', "utf8")],
      ["metadata.json", Buffer.from(JSON.stringify({ generatedAt: "2026-06-16T00:00:00.000Z" }), "utf8")],
    ]);
    // NB : on N'INCLUT PAS `tier` dans le manifeste signé de ce test. En prod le
    // builder le pose ("case_law") et la résolution Node réelle le préserve à la
    // vérif de signature ; mais sous vitest, l'import statique de @praxia/legal-knowledge
    // par le manager charge une instance qui strippe les champs de schéma récents
    // (tier/additionalTiers) au parse → le canonical de vérif diffèrerait du
    // canonical signé (par la source, qui le garde) → "signature invalid" factice.
    // L'émission de `tier` est couverte par le test builder (repository-writer).
    const jpManifest = {
      packId: "fr-official",
      jurisdictionId: "FR",
      version,
      generatedAt: "2026-06-16T00:00:00.000Z",
      minAppVersion: "0.1.0",
      clientSearchIndex: false,
      coverage,
      sourceSnapshot: [{ sourceId: "jade", checkedAt: "2026-06-16T00:00:00.000Z", upstreamVersion: "2026-06-16" }],
      artifacts: [...buffers.entries()].map(([artifactPath, buffer]) =>
        artifactFor(artifactPath, TIER_ROLES[artifactPath] ?? "metadata", buffer),
      ),
    } satisfies LegalPackManifest;
    return { buffers, jpManifest, signature: signManifest(jpManifest, privateKeyPem) };
  }

  // Pose un Cœur ACTIF (manifeste avec additionalTiers + install-record) dont
  // installAdditionalTiers lit les paliers à compléter.
  function writeActiveCore(dataRoot: string): void {
    const activeDir = path.join(dataRoot, "legal-knowledge", "active", "FR");
    mkdirSync(activeDir, { recursive: true });
    const coreManifest = {
      ...manifest,
      tier: "core",
      additionalTiers: [{ tier: "case_law", path: "jurisprudence" }],
    };
    writeFileSync(path.join(activeDir, "manifest.json"), JSON.stringify(coreManifest), "utf8");
    writeFileSync(
      path.join(activeDir, "install-record.json"),
      JSON.stringify({
        packId: "fr-official",
        jurisdictionId: "FR",
        version: "2026.05.21",
        activeDir,
        installedAt: "2026-06-16T00:00:00.000Z",
        previousVersion: null,
      }),
      "utf8",
    );
  }

  function tierManager(
    dataRoot: string,
    keys: { publicKeyPem: string; privateKeyPem: string },
    pack: ReturnType<typeof buildJurisprudencePack>,
  ) {
    return createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      validateLegalPackDirectory: passingValidator,
      fetchJson: async (url) => {
        if (url.endsWith("/FR/jurisprudence/manifest.json")) {
          return { manifest: pack.jpManifest, signature: pack.signature };
        }
        throw new Error(`unexpected json url: ${url}`);
      },
      fetchBytes: async (url) => {
        const name = decodeURIComponent(url.split("/").at(-1) ?? "");
        const buffer = pack.buffers.get(name);
        if (!buffer) throw new Error(`unexpected artifact url: ${url}`);
        return buffer;
      },
    });
  }

  it("installe la jurisprudence dans active/FR/jurisprudence/ puis est idempotent", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-tier-"));
    const keys = generateSigningKeys();
    writeActiveCore(dataRoot);
    const pack = buildJurisprudencePack("2026.06.16", keys.privateKeyPem);
    const manager = tierManager(dataRoot, keys, pack);

    const results = await manager.installAdditionalTiers({ jurisdictionId: "FR", currentAppVersion: "0.1.0" });
    expect(results).toEqual([{ tierPath: "jurisprudence", status: "installed", version: "2026.06.16" }]);

    const jpDir = path.join(dataRoot, "legal-knowledge", "active", "FR", "jurisprudence");
    expect(existsSync(path.join(jpDir, "search.sqlite"))).toBe(true); // .gz décompressé
    expect(existsSync(path.join(jpDir, "search.sqlite.gz"))).toBe(false); // .gz supprimé
    expect(existsSync(path.join(jpDir, "install-record.json"))).toBe(true);
    // Le Cœur n'a pas été touché.
    expect(existsSync(path.join(dataRoot, "legal-knowledge", "active", "FR", "manifest.json"))).toBe(true);

    // 2e passage : déjà à jour → current, pas de re-téléchargement.
    const again = await manager.installAdditionalTiers({ jurisdictionId: "FR", currentAppVersion: "0.1.0" });
    expect(again).toEqual([{ tierPath: "jurisprudence", status: "current", version: "2026.06.16" }]);
  });

  it("télécharge le palier jurisprudence depuis le CDN signé quand le portail l'accorde", async () => {
    // La jurisprudence (~3 Go) est le PLUS GROS download. Comme le Cœur, ses
    // artefacts doivent passer par le POP CDN signé (rapide), pas par l'origine.
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-tier-"));
    const keys = generateSigningKeys();
    writeActiveCore(dataRoot);
    const pack = buildJurisprudencePack("2026.06.16", keys.privateKeyPem);
    const calls: Array<{ url: string; auth: string | undefined }> = [];
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      validateLegalPackDirectory: passingValidator,
      fetchJson: async (url) => {
        if (url.endsWith("/FR/jurisprudence/manifest.json")) {
          return { manifest: pack.jpManifest, signature: pack.signature };
        }
        throw new Error(`unexpected json url: ${url}`);
      },
      authorizeArtifactDownload: async () => ({
        headers: { Authorization: "Bearer tier-token" },
        cdn: { baseUrl: "https://cdn.example.test", query: "token=sig&expires=99" },
      }),
      fetchArtifact: async ({ url, targetPath, headers, onChunk }) => {
        calls.push({ url, auth: headers?.Authorization });
        const name = decodeURIComponent(url.split("?")[0]!.split("/").at(-1) ?? "");
        const buffer = pack.buffers.get(name);
        if (!buffer) throw new Error(`unexpected artifact url: ${url}`);
        await writeFile(targetPath, buffer);
        onChunk?.(buffer.byteLength);
        return { sha256: createHash("sha256").update(buffer).digest("hex"), bytes: buffer.byteLength };
      },
    });

    const results = await manager.installAdditionalTiers({ jurisdictionId: "FR", currentAppVersion: "0.1.0" });
    expect(results).toEqual([{ tierPath: "jurisprudence", status: "installed", version: "2026.06.16" }]);

    // Tous les artefacts du palier sont allés au CDN (cdn.example.test), via le sous-chemin
    // jurisprudence/, query signée, SANS Bearer — plus jamais l'origine lente.
    const cdnCalls = calls.filter((c) => c.url.includes("cdn.example.test"));
    expect(cdnCalls.length).toBeGreaterThanOrEqual(1);
    for (const call of cdnCalls) {
      expect(call.url).toMatch(
        /^https:\/\/cdn\.example\.test\/FR\/jurisprudence\/[^?]+\?token=sig&expires=99$/,
      );
      expect(call.auth).toBeUndefined();
    }
    // Aucun échec CDN → aucun fallback origine.
    expect(calls.filter((c) => c.url.startsWith("https://packs.example.test/"))).toHaveLength(0);
  });

  it("retourne 'failed' (sans exception) si le manifeste du palier est introuvable", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-tier-fail-"));
    const keys = generateSigningKeys();
    writeActiveCore(dataRoot);
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      validateLegalPackDirectory: passingValidator,
      fetchJson: async () => {
        throw new Error("legal pack manifest fetch failed: 404");
      },
      fetchBytes: async () => {
        throw new Error("unreachable");
      },
    });
    const results = await manager.installAdditionalTiers({ jurisdictionId: "FR", currentAppVersion: "0.1.0" });
    expect(results).toHaveLength(1);
    expect(results[0]?.tierPath).toBe("jurisprudence");
    expect(results[0]?.status).toBe("failed");
  });

  it("sans Cœur actif, ne fait rien (tableau vide)", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-tier-none-"));
    const keys = generateSigningKeys();
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      validateLegalPackDirectory: passingValidator,
      fetchJson: async () => ({}),
    });
    expect(await manager.installAdditionalTiers({ jurisdictionId: "FR", currentAppVersion: "0.1.0" })).toEqual([]);
  });

  // Task 3.1 WS3 — un palier prébuild (search.sqlite.gz, clientSearchIndex absent)
  // s'installe par décompression uniquement : buildLegalSearchSqliteFromChunks ne
  // doit PAS être appelé et search.sqlite doit exister (depuis le .gz décompressé).
  it("palier prébuild : search.sqlite posé par décompression, buildLegalSearchSqliteFromChunks NON appelé", async () => {
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-tier-prebuilt-"));
    const keys = generateSigningKeys();
    writeActiveCore(dataRoot);
    const pack = buildJurisprudencePack("2026.06.20", keys.privateKeyPem);

    buildLegalSearchSqliteFromChunksMock.mockClear();

    const manager = tierManager(dataRoot, keys, pack);
    const results = await manager.installAdditionalTiers({ jurisdictionId: "FR", currentAppVersion: "0.1.0" });

    expect(results).toEqual([{ tierPath: "jurisprudence", status: "installed", version: "2026.06.20" }]);

    const jpDir = path.join(dataRoot, "legal-knowledge", "active", "FR", "jurisprudence");
    // Le search.sqlite.gz est décompressé en search.sqlite — l'index est prêt sans build client.
    expect(existsSync(path.join(jpDir, "search.sqlite"))).toBe(true);
    // Le .gz est supprimé après décompression (decompressGzArtifacts).
    expect(existsSync(path.join(jpDir, "search.sqlite.gz"))).toBe(false);
    // Aucun build client-side ne doit avoir été déclenché (clientSearchIndex absent).
    expect(buildLegalSearchSqliteFromChunksMock).not.toHaveBeenCalled();
  });

  // Task 3.3 WS3 — le Cœur (installUpdate) résout AVANT et INDÉPENDAMMENT de
  // l'installation du palier jurisprudence. Le palier est lancé fire-and-forget
  // via installAdditionalTiersInBackground dans main.ts : un appel à installUpdate
  // seul ne déclenche PAS installAdditionalTiers.
  it("installUpdate (Cœur) résout sans déclencher installAdditionalTiers", async () => {
    // Ce test vérifie la garantie manager-level : installUpdate ne connaît pas les
    // paliers — c'est main.ts qui enchaîne installAdditionalTiers en fire-and-forget.
    // Conséquence : un client qui appelle installUpdate obtient son résultat même si
    // aucun palier n'est disponible.
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-tier-core-only-"));
    const keys = generateSigningKeys();
    const artifacts = task3ArtifactBuffers();
    const coreManifest = {
      ...manifest,
      tier: "core",
      additionalTiers: [{ tier: "case_law", path: "jurisprudence" }],
      artifacts: artifactManifestEntries(artifacts),
    } satisfies LegalPackManifest;

    // fetchBytes compte les appels pour détécter si une URL palier est appelée.
    const fetchedUrls: string[] = [];
    const manager = createHermeticManager({
      dataRoot,
      repositoryBaseUrl: "https://packs.example.test/legal",
      signaturePublicKey: keys.publicKeyPem,
      validateLegalPackDirectory: passingValidator,
      fetchJson: async (url) => {
        if (url.endsWith("/FR/manifest.json")) {
          return { manifest: coreManifest, signature: signManifest(coreManifest, keys.privateKeyPem) };
        }
        throw new Error(`unexpected json url: ${url}`);
      },
      fetchBytes: async (url) => {
        fetchedUrls.push(url);
        const name = url.split("/").at(-1) ?? "";
        const buffer = artifacts.get(name);
        if (!buffer) throw new Error(`unexpected artifact url: ${url}`);
        return buffer;
      },
    });

    // installUpdate résout avec succès.
    const result = await manager.installUpdate({ jurisdictionId: "FR", currentAppVersion: "0.1.0" });
    expect(result).toMatchObject({ status: "installed", jurisdictionId: "FR" });

    // Aucune URL de palier (jurisprudence/) n'a été consultée : c'est installAdditionalTiers
    // qui les appelle, séparément, en fire-and-forget depuis main.ts.
    expect(fetchedUrls.some((u) => u.includes("jurisprudence"))).toBe(false);
  });
});
