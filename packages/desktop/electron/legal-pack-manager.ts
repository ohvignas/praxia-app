import { createHash, verify as cryptoVerify } from "node:crypto";
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import { appendFile, mkdir, readFile, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, win32 } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

import {
  buildLegalSearchSqliteFromChunks,
  encryptLegalPackDbInPlace,
  ensureLegalDocumentOffsetIndex,
  ensureLegalLibraryStatsSidecar,
  ensureLegalLibraryTocIndex,
  parseDeltaManifest,
  planDeltaOrFull,
  resolveKnowledgePackKeyHex,
  resolveLegalPackKeyHex,
  validateLegalPackDirectory as canonicalValidateLegalPackDirectory,
  verifyCanonical,
  verifyDeltaManifestSignature,
  type DeltaIndex,
  type DeltaManifest,
} from "@praxia/legal-knowledge";

import { applyDelta as defaultApplyDelta, type ApplyDeltaInput, type ApplyDeltaResult } from "./legal-pack-delta.js";
import {
  estimatePackDiskBytes,
  freeDiskBytes as defaultFreeDiskBytes,
  hasRoomToEncryptInPlace,
} from "./legal-pack-disk.js";
import { formatBytes } from "./format-units";

export type JurisdictionId = "FR" | "CA-FED" | "CA-QC" | "US-FED" | "US-CA" | "US-NY";

export interface LegalPackArtifact {
  path: string;
  sha256: string;
  bytes: number;
  role: "metadata" | "index" | "citations" | "toc" | "documents" | "connector_config" | "search_index";
  // Présents UNIQUEMENT sur les artefacts gzip (`*.gz`) d'un pack à index de
  // recherche client (`clientSearchIndex`). Signés par le builder → DOIVENT être
  // préservés tels quels, sinon les octets canoniques diffèrent et la signature
  // du manifeste échoue (« legal pack signature invalid »).
  uncompressedSha256?: string;
  uncompressedBytes?: number;
}

export interface LegalPackCoverage {
  label: string;
  canonicalNotice: string;
  jurisdictions: JurisdictionId[];
  sourceKinds: Array<
    "statute" | "case_law" | "regulation" | "administrative_guidance" | "convention" | "constit"
  >;
}

export interface InstalledLegalPack {
  packId: string;
  jurisdictionId: JurisdictionId;
  version: string;
}

export interface LegalPackUpdatePlan {
  action: "install" | "update" | "none";
  packId: string;
  jurisdictionId: JurisdictionId;
  targetVersion: string;
  rollbackVersion: string | null;
  stagingDirName: string | null;
  artifacts: LegalPackArtifact[];
  artifactCount: number;
  totalBytes: number;
  reason: string;
}

export interface LegalPackPlanUpdateInput {
  jurisdictionId: JurisdictionId;
  currentAppVersion: string;
}

export type LegalPackStatus =
  | {
      status: "not_installed";
      jurisdictionId: JurisdictionId;
    }
  | {
      status: "installed";
      jurisdictionId: JurisdictionId;
      packId: string;
      version: string;
      installedAt: string;
      activeDir: string;
      previousVersion: string | null;
      generatedAt?: string;
      coverage?: LegalPackCoverage;
      sourceSnapshot?: LegalPackManifest["sourceSnapshot"];
    };

export interface LegalPackPlannedUpdate extends LegalPackUpdatePlan {
  manifestUrl: string;
  artifactUrls: Array<{
    path: string;
    url: string;
    sha256: string;
    bytes: number;
  }>;
}

export type FetchJson = (url: string, headers?: Record<string, string>) => Promise<unknown>;
export type FetchBytes = (url: string, headers?: Record<string, string>) => Promise<Uint8Array>;
/**
 * Fournit les en-têtes d'autorisation pour télécharger les artefacts payants du
 * pack (ex. `{ Authorization: "Bearer <token>" }`). Appelé une fois par cycle de
 * MAJ : l'implémentation (côté Electron) demande un jeton court au portail via
 * `/api/pack-token` en prouvant la licence active. Retourne `{}` si non requis.
 */
export type AuthorizeArtifactDownload = () => Promise<Record<string, string> | ArtifactDownloadAuthorization>;
export interface ArtifactDownloadAuthorization {
  /** En-têtes pour l'ORIGINE (`Authorization: Bearer …`). */
  headers: Record<string, string>;
  /**
   * Accès CDN signé (optionnel) : les artefacts sont alors téléchargés depuis
   * le POP (`baseUrl` + chemin + `?query`) — le jeton vit dans la query, pas
   * dans les en-têtes. Le retry retombe TOUJOURS sur l'origine directe.
   */
  cdn?: { baseUrl: string; query: string };
}

/** Rétro-compat : un simple Record d'en-têtes reste un contrat valide. */
function normalizeDownloadAuth(
  raw: Record<string, string> | ArtifactDownloadAuthorization,
): ArtifactDownloadAuthorization {
  const candidate = raw as ArtifactDownloadAuthorization;
  return typeof candidate.headers === "object" && candidate.headers !== null
    ? candidate
    : { headers: raw as Record<string, string> };
}
export interface DownloadedArtifact {
  sha256: string;
  bytes: number;
}
interface WriteStreamErrorTracker {
  failure: Error | null;
  rejected: Promise<never>;
}
interface CanonicalLegalPackValidationResult {
  valid: boolean;
  errors: string[];
}
type ValidateLegalPackDirectory = (input: {
  packDir: string;
  signature: string;
  signaturePublicKey: string;
}) => Promise<CanonicalLegalPackValidationResult>;
export type FetchArtifact = (input: {
  url: string;
  targetPath: string;
  artifact: LegalPackArtifact;
  headers?: Record<string, string>;
  /** Appelé à chaque chunk reçu avec son nombre d'octets (progression continue). */
  onChunk?: (deltaBytes: number) => void;
}) => Promise<DownloadedArtifact | void>;
export type PlanLegalPackUpdate = (input: {
  installed: InstalledLegalPack | null;
  remote: unknown;
  signature: string;
  signaturePublicKey: string;
  currentAppVersion: string;
}) => LegalPackUpdatePlan;

export type ApplyDelta = (input: ApplyDeltaInput) => Promise<ApplyDeltaResult>;

export interface LegalPackManagerOptions {
  dataRoot: string;
  repositoryBaseUrl: string;
  signaturePublicKey: string;
  fetchJson?: FetchJson;
  fetchBytes?: FetchBytes;
  fetchArtifact?: FetchArtifact;
  authorizeArtifactDownload?: AuthorizeArtifactDownload;
  planLegalPackUpdate?: PlanLegalPackUpdate;
  validateLegalPackDirectory?: ValidateLegalPackDirectory;
  applyDelta?: ApplyDelta;
  /** Injectable pour testabilité ; défaut = statfs réel sur le volume du dataRoot. */
  freeDiskBytes?: (dir: string) => Promise<number>;
  /**
   * Progression CONTINUE du téléchargement (cumul d'octets sur tous les
   * artefacts du plan). Sans elle, l'UI reste figée à « 0 % » pendant tout le
   * download multi-Go — l'utilisateur croit que rien ne se passe.
   */
  onDownloadProgress?: (progress: { bytesDownloaded: number; totalBytes: number; version: string }) => void;
  /**
   * Phases LONGUES de fin d'install (gunzip multi-Go puis build de l'index de
   * recherche). Sans elles, l'UI reste figée à 89 % pendant plusieurs minutes.
   * `version` = version RÉELLE du manifeste en cours d'installation, affichée
   * partout dans l'UI (indicateur, onboarding, réglages).
   */
  onInstallPhase?: (phase: "decompress" | "index", version: string) => void;
}

export interface LegalPackManager {
  getStatus(jurisdictionId: JurisdictionId): Promise<LegalPackStatus>;
  planUpdate(input: LegalPackPlanUpdateInput): Promise<LegalPackPlannedUpdate>;
  installUpdate(input: LegalPackPlanUpdateInput): Promise<LegalPackInstallResult>;
  // Tiering (plan fast-install Phase 3) : installe les paliers additionnels
  // (jurisprudence) listés par le manifeste Cœur ACTIF, dans
  // `active/<jid>/<tierPath>/`. Appelé EN FOND par le main après que le Cœur
  // est prêt — le Cœur (déjà installé par installUpdate) rend la bibliothèque
  // utilisable ; ceci complète la couverture sans bloquer l'utilisateur.
  installAdditionalTiers(input: LegalPackPlanUpdateInput): Promise<TierInstallResult[]>;
}

export type TierInstallResult =
  | { tierPath: string; status: "current"; version: string }
  | { tierPath: string; status: "installed"; version: string }
  | { tierPath: string; status: "failed"; error: string };

export type LegalPackInstallResult =
  | {
      status: "current";
      jurisdictionId: JurisdictionId;
      version: string;
      reason: string;
    }
  | {
      status: "installed";
      jurisdictionId: JurisdictionId;
      packId: string;
      version: string;
      previousVersion: string | null;
      activeDir: string;
    };

interface SignedManifestEnvelope {
  manifest: unknown;
  signature: string;
}

interface InstalledLegalPackRecord {
  packId: string;
  jurisdictionId: JurisdictionId;
  version: string;
  activeDir: string;
  installedAt: string;
  previousVersion: string | null;
  generatedAt?: string;
  coverage?: LegalPackCoverage;
  sourceSnapshot?: LegalPackManifest["sourceSnapshot"];
}

export function createLegalPackManager(options: LegalPackManagerOptions): LegalPackManager {
  const dataRoot = resolve(options.dataRoot);
  const repositoryBaseUrl = stripTrailingSlashes(options.repositoryBaseUrl);
  const fetchJson = options.fetchJson ?? defaultFetchJson;
  const fetchArtifact = options.fetchArtifact ?? (options.fetchBytes ? fetchBytesArtifact(options.fetchBytes) : defaultFetchArtifact);
  const authorizeArtifactDownload = options.authorizeArtifactDownload ?? (() => Promise.resolve({}));
  const applyDelta = options.applyDelta ?? defaultApplyDelta;

  async function getStatus(jurisdictionId: JurisdictionId): Promise<LegalPackStatus> {
    const record = await readInstalledLegalPack(dataRoot, jurisdictionId);
    if (record === null) return { status: "not_installed", jurisdictionId };
    return { status: "installed", ...record };
  }

  async function planUpdate(input: LegalPackPlanUpdateInput): Promise<LegalPackPlannedUpdate> {
    const { manifestUrl, plan } = await fetchPlannedUpdate(input);
    return {
      ...plan,
      manifestUrl,
      artifactUrls: plan.artifacts.map((artifact) => ({
        path: artifact.path,
        url: buildPackUrl(repositoryBaseUrl, input.jurisdictionId, artifact.path),
        sha256: artifact.sha256,
        bytes: artifact.bytes,
      })),
    };
  }

  async function installUpdate(input: LegalPackPlanUpdateInput): Promise<LegalPackInstallResult> {
    const { envelope, manifest, plan } = await fetchPlannedUpdate(input);
    if (plan.action === "none") {
      return {
        status: "current",
        jurisdictionId: plan.jurisdictionId,
        version: plan.targetVersion,
        reason: plan.reason,
      };
    }

    // Préflight disque : refuse AVANT le moindre octet téléchargé si le volume ne
    // peut pas contenir l'empreinte PIC (staging + décompressé + index + marge).
    // Volontairement appliqué AUSSI aux MAJ delta : un delta peut retomber en
    // full download, et l'activation garde l'ancien pack en rollback/ — le pic
    // d'une MAJ est donc ≥ celui d'une install. Refuser net vaut mieux qu'un
    // ENOSPC au milieu (constaté en réel le 2026-06-11).
    const requiredBytes = estimatePackDiskBytes(plan.artifacts, { encrypted: manifest.encrypted === true });
    const free = await (options.freeDiskBytes ?? defaultFreeDiskBytes)(dataRoot);
    if (free < requiredBytes) {
      throw new Error(
        `insufficient_disk: ${formatBytes(requiredBytes, { round: "up" })} requis, ${formatBytes(free, { round: "down" })} libres`,
      );
    }

    // Les artefacts du pack sont PAYANTS : on prouve d'abord le droit (licence
    // active) en récupérant un jeton court auprès du portail, injecté en
    // `Authorization: Bearer` sur chaque téléchargement d'artefact. Le manifeste
    // (déjà téléchargé plus haut) reste public. `{}` si l'auth n'est pas requise.
    const downloadAuth = normalizeDownloadAuth(await authorizeArtifactDownload());
    const downloadHeaders = downloadAuth.headers;

    // Incremental delta path: when updating an already-installed pack, try to
    // transfer only what changed (delta) instead of the full multi-GB pack. Any
    // problem (no delta index, no matching hop, bad signature, download/apply
    // failure) FALLS BACK to the full-download path below. `applyDelta` guarantees
    // the active pack is byte-identical on failure, so a delta attempt is safe.
    if (plan.action === "update" && plan.rollbackVersion !== null) {
      const deltaResult = await tryDeltaUpdate({ input, plan, manifest, installedVersion: plan.rollbackVersion, headers: downloadHeaders });
      if (deltaResult !== null) return deltaResult;
    }

    if (plan.stagingDirName === null) throw new Error("legal pack staging directory missing");

    const stagingRoot = join(dataRoot, "legal-knowledge", "staging");
    const stagingDir = join(stagingRoot, plan.stagingDirName);
    await rm(stagingDir, { recursive: true, force: true });
    await mkdir(stagingDir, { recursive: true });
    // Tout ce qui suit la création du staging est gardé dans un try/catch : sur
    // N'IMPORTE quelle erreur (download, validation, décompression, rename
    // d'activation), on supprime le staging pour ne pas accumuler plusieurs Go de
    // fichiers partiels. Après un rename réussi, stagingDir n'existe plus → le rm
    // de cleanup est un no-op. Même pattern que installSingleTierUnlocked (~l.643).
    try {
    // Manifeste BRUT (tel que signé) : le parse strippe additionalTiers en contexte
    // bundlé → la re-validation de signature échouerait sur le pack posé.
    await writeFile(join(stagingDir, "manifest.json"), JSON.stringify(envelope.manifest, null, 2), "utf8");
    await writeFile(join(stagingDir, "manifest.signature"), envelope.signature, "utf8");

    let bytesDownloaded = 0;
    const totalBytes = plan.totalBytes;
    // Le jeton de téléchargement du portail est COURT (15 min) et le pack fait
    // plusieurs Go (~30 min) : un jeton unique expire en cours de route → 401 au
    // milieu de l'install. On re-demande donc un jeton frais PAR artefact (la
    // vérif serveur se fait à l'ouverture de la requête : un gros artefact déjà
    // entamé n'est pas coupé), avec un retry unique re-authentifié sur 401.
    let auth = downloadAuth;
    for (const artifact of plan.artifacts) {
      const originUrl = buildPackUrl(repositoryBaseUrl, input.jurisdictionId, artifact.path);
      // 1re tentative : POP CDN si le portail l'a accordé (jeton dans la query,
      // pas d'en-tête) — débit POP local au lieu de la route origine↔client.
      const cdnUrl =
        auth.cdn !== undefined
          ? `${buildPackUrl(auth.cdn.baseUrl, input.jurisdictionId, artifact.path)}?${auth.cdn.query}`
          : null;
      const targetPath = safeJoin(stagingDir, artifact.path, "legal pack artifact");
      await mkdir(dirname(targetPath), { recursive: true });
      const baseline = bytesDownloaded;
      const fetchOnce = (url: string, headers: Record<string, string>) =>
        fetchArtifact({
          url,
          targetPath,
          artifact,
          headers,
          onChunk: (deltaBytes) => {
            bytesDownloaded += deltaBytes;
            options.onDownloadProgress?.({ bytesDownloaded, totalBytes, version: manifest.version });
          },
        });
      // Téléchargement + vérification d'intégrité DANS la même tentative : un
      // stream coupé « proprement » par le serveur (fin de fichier manquante,
      // constaté en réel : 1 860 Mo reçus pour 1 867 attendus, AUCUNE erreur
      // réseau) ne se voit qu'au sha/bytes mismatch — il doit déclencher le
      // même retry re-authentifié qu'une coupure réseau, pas un échec fatal.
      const fetchAndVerify = async (url: string, headers: Record<string, string>) => {
        const downloaded = await fetchOnce(url, headers);
        if (downloaded) await assertDownloadedArtifactStats(targetPath, downloaded, artifact);
      };
      try {
        await fetchAndVerify(cdnUrl ?? originUrl, cdnUrl !== null ? {} : auth.headers);
      } catch (error) {
        // Un seul retry, re-authentifié et TOUJOURS sur l'origine directe :
        // couvre le jeton expiré (401), les coupures réseau transitoires, les
        // downloads tronqués/corrompus (mismatch) ET un POP CDN défaillant —
        // le fichier est réécrit de zéro par fetchArtifact.
        if (!(error instanceof Error)) throw error;
        const retryable =
          /401|terminated|ECONNRESET|ETIMEDOUT|EPIPE|aborted|network|socket|sha256 mismatch|byte size mismatch/i.test(
            error.message,
          );
        if (!retryable) throw error;
        bytesDownloaded = baseline;
        auth = normalizeDownloadAuth(await authorizeArtifactDownload());
        await fetchAndVerify(originUrl, auth.headers);
      }
    }

    const validation = await validateStagedPack({
      packDir: stagingDir,
      manifest,
      signature: envelope.signature,
      signaturePublicKey: options.signaturePublicKey,
      ...(options.validateLegalPackDirectory ? { validateLegalPackDirectory: options.validateLegalPackDirectory } : {}),
    });
    if (!validation.valid) throw new Error(`legal pack validation failed: ${validation.errors.join("; ")}`);

    // sha256/bytes were verified on the COMPRESSED bytes above (manifest sha =
    // compressed sha = tamper-proof). Only AFTER that do we gunzip each .gz
    // artifact to its plain name so the active pack / RAG read plain files.
    options.onInstallPhase?.("decompress", manifest.version);
    await decompressGzArtifacts(stagingDir, manifest);

    const installed = await activateStagedLegalPack({
      dataRoot,
      stagingDir,
      manifest,
      ...(options.onInstallPhase ? { onInstallPhase: options.onInstallPhase } : {}),
    });
    return {
      status: "installed",
      jurisdictionId: installed.jurisdictionId,
      packId: installed.packId,
      version: installed.version,
      previousVersion: installed.previousVersion,
      activeDir: installed.activeDir,
    };
    } catch (e) {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
  }

  /**
   * Attempt an incremental delta update. Returns a successful install result, or
   * `null` to signal the caller to fall back to the full-download path. NEVER
   * throws: any delta-specific problem is caught, logged as a warning, and turned
   * into a `null` fallback so the update is never blocked by the delta optimisation.
   */
  async function tryDeltaUpdate(args: {
    input: LegalPackPlanUpdateInput;
    plan: LegalPackUpdatePlan;
    manifest: LegalPackManifest;
    installedVersion: string;
    headers: Record<string, string>;
  }): Promise<LegalPackInstallResult | null> {
    const { input, plan, manifest, installedVersion, headers } = args;
    try {
      const index = await fetchDeltaIndex(input.jurisdictionId);
      if (index === null) return null;

      const decision = planDeltaOrFull({ installedVersion, targetVersion: plan.targetVersion, index });
      if (decision.mode !== "delta") return null;

      // Fetch + parse + verify the delta manifest (same Ed25519 key as the full pack).
      const signedDeltaUrl = buildPackUrl(repositoryBaseUrl, input.jurisdictionId, `${decision.path}/manifest.signed.json`);
      const { manifest: deltaManifest, signature } = extractSignedDeltaManifest(await fetchJson(signedDeltaUrl, headers));
      if (!verifyDeltaManifestSignature(deltaManifest, signature, options.signaturePublicKey)) {
        console.warn(`[legal-pack] delta manifest signature invalid for ${decision.path}; falling back to full download`);
        return null;
      }
      if (deltaManifest.toVersion !== plan.targetVersion || deltaManifest.fromVersion !== installedVersion) {
        console.warn(`[legal-pack] delta manifest version mismatch for ${decision.path}; falling back to full download`);
        return null;
      }

      // Download the delta artifacts into a temp dir under staging, verifying each
      // file's sha256/bytes the same way the full path does.
      const stagingRoot = join(dataRoot, "legal-knowledge", "staging");
      const deltaDir = join(stagingRoot, `${deltaManifest.packId}-${plan.targetVersion}.delta-download`);
      await rm(deltaDir, { recursive: true, force: true });
      await mkdir(deltaDir, { recursive: true });
      for (const artifact of deltaManifest.artifacts) {
        const artifactUrl = buildPackUrl(repositoryBaseUrl, input.jurisdictionId, `${decision.path}/${artifact.path}`);
        const targetPath = safeJoin(deltaDir, artifact.path, "legal pack delta artifact");
        await mkdir(dirname(targetPath), { recursive: true });
        const downloaded = await fetchArtifact({
          url: artifactUrl,
          targetPath,
          artifact: { path: artifact.path, sha256: artifact.sha256, bytes: artifact.bytes, role: "metadata" },
          headers,
        });
        if (downloaded) {
          await assertDownloadedArtifactStats(targetPath, downloaded, {
            path: artifact.path,
            sha256: artifact.sha256,
            bytes: artifact.bytes,
            role: "metadata",
          });
        }
      }

      const applied = await applyDelta({
        dataRoot,
        jurisdictionId: input.jurisdictionId,
        deltaDir,
        toVersion: plan.targetVersion,
        manifest,
      });
      await rm(deltaDir, { recursive: true, force: true }).catch(() => undefined);
      return {
        status: "installed",
        jurisdictionId: applied.jurisdictionId,
        packId: deltaManifest.packId,
        version: applied.version,
        previousVersion: applied.previousVersion,
        activeDir: applied.activeDir,
      };
    } catch (error) {
      console.warn("[legal-pack] delta update failed; falling back to full download", error);
      return null;
    }
  }

  /** Fetch `delta/index.json`; tolerate any failure/404 by returning `null` (→ full). */
  async function fetchDeltaIndex(jurisdictionId: JurisdictionId): Promise<DeltaIndex | null> {
    // Index SIGNÉ : on vérifie la signature Ed25519 avant de router vers un delta.
    // Absent / non signé / signature invalide → null (= full download, sûr). Empêche
    // un serveur compromis de rediriger/downgrade via index.json non authentifié.
    const signedUrl = buildPackUrl(repositoryBaseUrl, jurisdictionId, "delta/index.signed.json");
    try {
      const envelope = (await fetchJson(signedUrl)) as { index?: unknown; signature?: unknown };
      if (
        typeof envelope.signature !== "string" ||
        !verifyCanonical(envelope.index, envelope.signature, options.signaturePublicKey)
      ) {
        return null;
      }
      return parseDeltaIndex(envelope.index);
    } catch {
      return null;
    }
  }

  async function fetchPlannedUpdate(input: LegalPackPlanUpdateInput): Promise<{
    manifestUrl: string;
    envelope: SignedManifestEnvelope;
    manifest: LegalPackManifest;
    plan: LegalPackUpdatePlan;
  }> {
    const manifestUrl = buildPackUrl(repositoryBaseUrl, input.jurisdictionId, "manifest.json");
    const envelope = extractSignedManifest(await fetchJson(manifestUrl));
    const manifest = parseLegalPackManifest(envelope.manifest);
    const installedRecord = await readInstalledLegalPack(dataRoot, input.jurisdictionId);
    const planner = options.planLegalPackUpdate ?? defaultPlanLegalPackUpdate;
    const plan = planner({
      installed:
        installedRecord === null
          ? null
          : {
              packId: installedRecord.packId,
              jurisdictionId: installedRecord.jurisdictionId,
              version: installedRecord.version,
            },
      // Manifeste BRUT (envelope.manifest), pas le parsé : le planner vérifie la
      // signature dessus, et le parse zod peut stripper des champs signés
      // (additionalTiers) dans le contexte bundlé → faux « signature invalid ».
      remote: envelope.manifest,
      signature: envelope.signature,
      signaturePublicKey: options.signaturePublicKey,
      currentAppVersion: input.currentAppVersion,
    });
    return { manifestUrl, envelope, manifest, plan };
  }

  // Verrou par palier (jid/tierPath) : sérialise des installSingleTier concurrents
  // (déclenchement fond après install Cœur + handler IPC user, ou nocturne) — sinon
  // deux téléchargements visent le MÊME stagingDir déterministe et le même rename
  // → état corrompu. Les appels concurrents se chaînent ; le skip-if-current rend
  // les suivants no-op une fois le 1er posé.
  const tierInstallLocks = new Map<string, Promise<TierInstallResult>>();

  // ── Tiering : installation des paliers additionnels (jurisprudence) en fond ──
  // ISOLÉ du chemin Cœur (installUpdate) : ne le modifie pas. Réutilise les mêmes
  // briques (fetchArtifact + vérif sha + validation signée + décompression), pose
  // le palier sous `active/<jid>/<tierPath>/` (où la recherche multi-paliers le lit).
  async function installAdditionalTiers(
    input: LegalPackPlanUpdateInput,
  ): Promise<TierInstallResult[]> {
    // `additionalTiers` est lu depuis le JSON BRUT du manifeste Cœur actif (pas via
    // parseLegalPackManifest, dont la préservation des champs optionnels dépend de
    // l'instance de schéma chargée — fragile selon le bundler de test). Le segment
    // de chemin est RE-VALIDÉ (anti-traversal) ; le manifeste du palier téléchargé
    // est de toute façon vérifié par SIGNATURE (validateStagedPack), donc un chemin
    // falsifié ne mène pas à l'installation d'un pack non signé par notre clé.
    const tierPaths = await readActiveCoreTierPaths(
      join(dataRoot, "legal-knowledge", "active", input.jurisdictionId),
    );
    const results: TierInstallResult[] = [];
    for (const tierPath of tierPaths) {
      try {
        results.push(await installSingleTier(input.jurisdictionId, tierPath, input.currentAppVersion));
      } catch (error) {
        results.push({
          tierPath,
          status: "failed",
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return results;
  }

  // Wrapper verrouillé : sérialise par clé jid/tierPath (voir tierInstallLocks).
  async function installSingleTier(
    jurisdictionId: JurisdictionId,
    tierPath: string,
    currentAppVersion: string,
  ): Promise<TierInstallResult> {
    const key = `${jurisdictionId}/${tierPath}`;
    const prior = tierInstallLocks.get(key) ?? Promise.resolve(null);
    const run = prior
      .catch(() => null)
      .then(() => installSingleTierUnlocked(jurisdictionId, tierPath, currentAppVersion));
    tierInstallLocks.set(key, run);
    try {
      return await run;
    } finally {
      if (tierInstallLocks.get(key) === run) tierInstallLocks.delete(key);
    }
  }

  async function installSingleTierUnlocked(
    jurisdictionId: JurisdictionId,
    tierPath: string,
    currentAppVersion: string,
  ): Promise<TierInstallResult> {
    const manifestUrl = buildPackUrl(repositoryBaseUrl, jurisdictionId, `${tierPath}/manifest.json`);
    const envelope = extractSignedManifest(await fetchJson(manifestUrl));
    const manifest = parseLegalPackManifest(envelope.manifest);
    if (comparePackVersions(currentAppVersion, manifest.minAppVersion) < 0) {
      throw new Error(`legal pack tier requires app version ${manifest.minAppVersion}`);
    }

    const activeRoot = join(dataRoot, "legal-knowledge", "active", jurisdictionId);
    const tierActiveDir = safeJoin(activeRoot, tierPath, "legal pack tier");
    // Déjà installé à cette version → no-op (le nocturne ne re-télécharge pas tout).
    if ((await readTierInstalledVersion(tierActiveDir)) === manifest.version) {
      return { tierPath, status: "current", version: manifest.version };
    }

    // Garde-fou disque AVANT tout téléchargement : un palier à index CLIENT
    // (jurisprudence : ~40 Go décompressés + index FTS local + journal de build)
    // ne doit JAMAIS saturer le disque. On estime l'empreinte PIC et on SKIP
    // (sans throw — best-effort, retenté au prochain lancement si l'espace revient)
    // quand l'espace manque. Constaté en réel : sans ce garde-fou, la jurisprudence
    // a rempli un disque jusqu'à ~0.
    const requiredBytes = estimatePackDiskBytes(manifest.artifacts, { encrypted: manifest.encrypted === true });
    const free = await (options.freeDiskBytes ?? defaultFreeDiskBytes)(dataRoot);
    if (free < requiredBytes) {
      const error = `insufficient_disk: ${formatBytes(requiredBytes, { round: "up" })} requis, ${formatBytes(free, { round: "down" })} libres`;
      console.warn(`[legal-pack] palier ${tierPath} ignoré — ${error}`);
      return { tierPath, status: "failed", error };
    }

    const stagingRoot = join(dataRoot, "legal-knowledge", "staging");
    const stagingDir = join(stagingRoot, `${jurisdictionId}-${tierPath}-${manifest.version}.tier-staging`);
    await rm(stagingDir, { recursive: true, force: true });
    await mkdir(stagingDir, { recursive: true });
    // Tout ce qui suit la création du staging est gardé : sur N'IMPORTE quelle
    // erreur (download, validation, décompression, rename d'activation), on
    // supprime le staging pour ne pas accumuler de répertoires partiels. Après un
    // rename réussi, stagingDir n'existe plus → le rm de cleanup est un no-op.
    try {
      // Écrire le manifeste BRUT (envelope.manifest, tel que signé), PAS le parsé :
      // le parse strippe additionalTiers en contexte bundlé → la re-validation de
      // signature (validateLegalPackDirectory) échouerait sur le pack posé.
      await writeFile(join(stagingDir, "manifest.json"), JSON.stringify(envelope.manifest, null, 2), "utf8");
      await writeFile(join(stagingDir, "manifest.signature"), envelope.signature, "utf8");

      // Téléchargement par artefact avec UN retry re-authentifié (le jeton portail
      // est court ; la jurisprudence est volumineuse → un jeton peut expirer en
      // route). Plus simple que le Cœur (pas d'optimisation POP CDN) : c'est du fond.
      let auth = normalizeDownloadAuth(await authorizeArtifactDownload());
      for (const artifact of manifest.artifacts) {
        const targetPath = safeJoin(stagingDir, artifact.path, "legal pack tier artifact");
        await mkdir(dirname(targetPath), { recursive: true });
        const fetchAndVerify = async (url: string, headers: Record<string, string>): Promise<void> => {
          const downloaded = await fetchArtifact({ url, targetPath, artifact, headers });
          if (downloaded) await assertDownloadedArtifactStats(targetPath, downloaded, artifact);
        };
        const originUrl = buildPackUrl(repositoryBaseUrl, jurisdictionId, `${tierPath}/${artifact.path}`);
        // 1re tentative : POP CDN si le portail l'accorde. La jurisprudence (~3 Go)
        // est le PLUS GROS download — sans le POP elle descendait de l'origine
        // (lente) alors que le Cœur passait déjà par le CDN. Query signée (pas
        // d'en-tête) ; fallback origine au retry re-authentifié, comme le Cœur.
        const cdnUrl =
          auth.cdn !== undefined
            ? `${buildPackUrl(auth.cdn.baseUrl, jurisdictionId, `${tierPath}/${artifact.path}`)}?${auth.cdn.query}`
            : null;
        try {
          await fetchAndVerify(cdnUrl ?? originUrl, cdnUrl !== null ? {} : auth.headers);
        } catch (error) {
          if (!(error instanceof Error)) throw error;
          const retryable =
            /401|terminated|ECONNRESET|ETIMEDOUT|EPIPE|aborted|network|socket|sha256 mismatch|byte size mismatch/i.test(
              error.message,
            );
          if (!retryable) throw error;
          auth = normalizeDownloadAuth(await authorizeArtifactDownload());
          await fetchAndVerify(originUrl, auth.headers);
        }
      }

      const validation = await validateStagedPack({
        packDir: stagingDir,
        manifest,
        signature: envelope.signature,
        signaturePublicKey: options.signaturePublicKey,
        ...(options.validateLegalPackDirectory
          ? { validateLegalPackDirectory: options.validateLegalPackDirectory }
          : {}),
      });
      if (!validation.valid) {
        throw new Error(`legal pack tier validation failed: ${validation.errors.join("; ")}`);
      }

      await decompressGzArtifacts(stagingDir, manifest);

      // Pose atomique du palier : on remplace `active/<jid>/<tierPath>/` (pas de
      // rollback par palier — un palier raté laisse l'ancien intact, ou absent).
      await mkdir(dirname(tierActiveDir), { recursive: true });
      await rm(tierActiveDir, { recursive: true, force: true });
      await rename(stagingDir, tierActiveDir);

      // Palier sans index prébuild (clientSearchIndex, ex. jurisprudence : son
      // index FTS ~22 Go n'est pas shippé) → on le bâtit localement depuis le
      // chunks.jsonl décompressé. SANS ça, le palier est installé mais NON
      // cherchable (searchLegalLibrary lit `<tier>/search.sqlite`). Best-effort :
      // un échec laisse le runtime retomber sur le streaming de chunks.jsonl.
      if (manifest.clientSearchIndex) {
        const sqlitePath = join(tierActiveDir, "search.sqlite");
        try {
          await buildLegalSearchSqliteFromChunks(join(tierActiveDir, "chunks.jsonl"), sqlitePath);
          const keyHex = resolveLegalPackKeyHex();
          if (keyHex !== null) {
            // Garde-fou disque AVANT le chiffrement : `encryptLegalPackDbInPlace` fait
            // un `PRAGMA hexrekey` dont le journal de rollback grossit jusqu'à ~la
            // taille de la base. Sur un disque juste, ce transitoire saturait à ~0 et
            // CORROMPAIT l'index (constaté en réel : jurisprudence FR, 50 Go → 0). On
            // refuse de chiffrer si ça ne laisse pas le plancher de sécurité : on
            // supprime alors l'index PLAINTEXT (jamais de données juridiques en clair
            // au repos) → recherche via streaming chunks.jsonl, et l'index sera
            // rebâti+chiffré au prochain lancement si l'espace revient.
            const dbBytes = (await stat(sqlitePath)).size;
            const free = await (options.freeDiskBytes ?? defaultFreeDiskBytes)(dataRoot);
            if (hasRoomToEncryptInPlace(dbBytes, free)) {
              encryptLegalPackDbInPlace(sqlitePath, keyHex);
            } else {
              await rm(sqlitePath, { force: true });
              console.warn(
                `[legal-pack] index ${tierPath} non chiffrable sans saturer le disque ` +
                  `(${formatBytes(free, { round: "down" })} libres, base ${formatBytes(dbBytes, { round: "up" })} ` +
                  `+ journal de rekey) → index supprimé, recherche via streaming chunks.jsonl.`,
              );
            }
          }
        } catch (error) {
          console.error("[legal-pack] tier client-side search index build failed:", error);
          // Le build a pu laisser un search.sqlite PARTIEL (ENOSPC en cours) : on le
          // supprime pour ne pas servir un index corrompu → fallback streaming propre.
          await rm(sqlitePath, { force: true }).catch(() => undefined);
        }
      }
      // Réchauffe l'index offset documents du palier (jurisprudence ~717 k docs) :
      // sans ça, la 1re ouverture d'une décision scanne le gros documents.jsonl.
      // Best-effort, comme l'install du Cœur.
      try {
        await ensureLegalDocumentOffsetIndex(tierActiveDir);
      } catch (error) {
        console.error("[legal-pack] tier document offset index warm-up failed:", error);
      }

      // Recalcule le sidecar de stats pour INCLURE ce palier (jurisprudence →
      // « Décisions de justice »). Sans ça, les stats restent figées au Cœur
      // (calculées avant la fin de ce palier) et l'UI n'affiche jamais la
      // jurisprudence. Best-effort : un échec ne casse pas l'install.
      try {
        await ensureLegalLibraryStatsSidecar(activeRoot);
      } catch (error) {
        console.error("[legal-pack] tier library-stats recompute failed:", error);
      }

      await writeFile(
        join(tierActiveDir, "install-record.json"),
        JSON.stringify(
          { tier: manifest.tier ?? null, version: manifest.version, installedAt: new Date().toISOString() },
          null,
          2,
        ),
        "utf8",
      );
      return { tierPath, status: "installed", version: manifest.version };
    } catch (error) {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  return { getStatus, planUpdate, installUpdate, installAdditionalTiers };
}

async function defaultFetchJson(url: string, headers?: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, { method: "GET", ...(headers ? { headers } : {}) });
  if (!response.ok) throw new Error(`legal pack manifest fetch failed: ${response.status}`);
  return response.json();
}

function fetchBytesArtifact(fetchBytes: FetchBytes): FetchArtifact {
  return async (input) => {
    const bytes = await fetchBytes(input.url, input.headers);
    await writeFile(input.targetPath, bytes);
    input.onChunk?.(bytes.byteLength);
    return {
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.byteLength,
    };
  };
}

const ARTIFACT_FETCH_TIMEOUT_MS = 30 * 60 * 1000;

async function defaultFetchArtifact(input: {
  url: string;
  targetPath: string;
  artifact?: { bytes?: number };
  headers?: Record<string, string>;
  onChunk?: (deltaBytes: number) => void;
}): Promise<DownloadedArtifact> {
  const expectedBytes = typeof input.artifact?.bytes === "number" ? input.artifact.bytes : undefined;

  // Resume support: if a partial file exists from a previous interrupted download,
  // attempt to resume via `Range: bytes=N-` and append to it. If the server replies
  // 200 instead of 206 (no Range support), truncate and start over — safe fallback.
  const existingStat = await stat(input.targetPath).catch(() => null);
  const resumeFrom = existingStat?.size ?? 0;

  // Timeout : un serveur lent/hostile ne peut pas bloquer la MAJ indéfiniment.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ARTIFACT_FETCH_TIMEOUT_MS);
  try {
    const requestHeaders: Record<string, string> = { ...input.headers };
    if (resumeFrom > 0) {
      requestHeaders["Range"] = `bytes=${resumeFrom}-`;
    }
    const response = await fetch(input.url, {
      method: "GET",
      signal: controller.signal,
      headers: requestHeaders,
    });
    if (!response.ok) throw new Error(`legal pack artifact fetch failed: ${response.status}`);
    if (response.body === null) throw new Error("legal pack artifact response body is empty");

    const isResume = response.status === 206 && resumeFrom > 0;
    if (!isResume && resumeFrom > 0) {
      // Server doesn't support Range (returned 200): truncate the partial file so
      // writeResponseBodyToFile starts from byte 0 with a fresh WriteStream.
      await writeFile(input.targetPath, new Uint8Array(0));
    }

    // Pré-check taille : refuse un corps bien plus gros qu'annoncé (anti-saturation disque).
    // For a 206 response the content-length is the *remaining* bytes, not the full size.
    const declared = Number(response.headers.get("content-length") ?? "0");
    const remainingExpected = expectedBytes !== undefined ? expectedBytes - (isResume ? resumeFrom : 0) : undefined;
    if (remainingExpected !== undefined && declared > remainingExpected + 1024) {
      throw new Error("legal pack artifact larger than manifest declares");
    }

    if (isResume) {
      return await appendResponseBodyToFile(response.body, input.targetPath, resumeFrom, expectedBytes, input.onChunk);
    }
    return await writeResponseBodyToFile(response.body, input.targetPath, expectedBytes, input.onChunk);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Appends the response body to an existing partial file (resume from `alreadyReceived`
 * bytes). The final SHA-256 is computed over the ENTIRE file (prefix already on disk +
 * appended suffix) — identical to the non-resume path so integrity verification is
 * unchanged.
 */
async function appendResponseBodyToFile(
  body: ReadableStream<Uint8Array>,
  targetPath: string,
  alreadyReceived: number,
  expectedTotalBytes?: number,
  onChunk?: (deltaBytes: number) => void,
): Promise<DownloadedArtifact> {
  // Hash the prefix that is already on disk.
  const hash = createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    const prefixStream = createReadStream(targetPath, { end: alreadyReceived - 1 });
    prefixStream.once("error", reject);
    prefixStream.once("end", resolve);
    prefixStream.on("data", (chunk: string | Buffer) => { hash.update(chunk); });
  });

  const stream = createWriteStream(targetPath, { flags: "a" });
  const streamErrors = trackWriteStreamErrors(stream);
  let bytes = alreadyReceived;
  const reader = body.getReader();
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      hash.update(result.value);
      bytes += result.value.byteLength;
      if (expectedTotalBytes !== undefined && bytes > expectedTotalBytes + 1024) {
        throw new Error("legal pack artifact exceeds declared byte size");
      }
      await writeStreamChunk(stream, result.value, streamErrors);
      onChunk?.(result.value.byteLength);
    }
    await finishWriteStream(stream, streamErrors);
    return { sha256: hash.digest("hex"), bytes };
  } catch (error) {
    stream.destroy();
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function writeResponseBodyToFile(
  body: ReadableStream<Uint8Array>,
  targetPath: string,
  expectedBytes?: number,
  onChunk?: (deltaBytes: number) => void,
): Promise<DownloadedArtifact> {
  const reader = body.getReader();
  const stream = createWriteStream(targetPath);
  const streamErrors = trackWriteStreamErrors(stream);
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      hash.update(result.value);
      bytes += result.value.byteLength;
      // Cap anti-saturation : un serveur qui envoie plus que la taille annoncée est coupé.
      if (expectedBytes !== undefined && bytes > expectedBytes + 1024) {
        throw new Error("legal pack artifact exceeds declared byte size");
      }
      await writeStreamChunk(stream, result.value, streamErrors);
      onChunk?.(result.value.byteLength);
    }
    await finishWriteStream(stream, streamErrors);
    return { sha256: hash.digest("hex"), bytes };
  } catch (error) {
    stream.destroy();
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function trackWriteStreamErrors(stream: WriteStream): WriteStreamErrorTracker {
  const tracker: WriteStreamErrorTracker = {
    failure: null,
    rejected: new Promise<never>((_, reject) => {
      stream.once("error", (error: Error) => {
        tracker.failure = error;
        reject(error);
      });
    }),
  };
  void tracker.rejected.catch(() => undefined);
  return tracker;
}

function assertWriteStreamHealthy(tracker: WriteStreamErrorTracker): void {
  if (tracker.failure) throw tracker.failure;
}

async function writeStreamChunk(
  stream: WriteStream,
  chunk: Uint8Array,
  tracker: WriteStreamErrorTracker,
): Promise<void> {
  assertWriteStreamHealthy(tracker);
  if (stream.write(chunk)) {
    assertWriteStreamHealthy(tracker);
    return;
  }
  await new Promise<void>((resolveDrain, reject) => {
    const cleanup = () => {
      stream.off("drain", onDrain);
      stream.off("error", onError);
    };
    const onDrain = () => {
      cleanup();
      resolveDrain();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    stream.once("drain", onDrain);
    stream.once("error", onError);
  });
  assertWriteStreamHealthy(tracker);
}

async function finishWriteStream(stream: WriteStream, tracker: WriteStreamErrorTracker): Promise<void> {
  assertWriteStreamHealthy(tracker);
  await new Promise<void>((resolveFinish, reject) => {
    const cleanup = () => {
      stream.off("finish", onFinish);
      stream.off("error", onError);
    };
    const onFinish = () => {
      cleanup();
      resolveFinish();
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    stream.once("finish", onFinish);
    stream.once("error", onError);
    stream.end();
  });
  assertWriteStreamHealthy(tracker);
}

async function fileArtifactStats(path: string): Promise<DownloadedArtifact> {
  return new Promise((resolveStats, reject) => {
    const hash = createHash("sha256");
    let bytes = 0;
    const stream = createReadStream(path);
    stream.on("data", (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      hash.update(buffer);
      bytes += buffer.byteLength;
    });
    stream.once("error", reject);
    stream.once("end", () => resolveStats({ sha256: hash.digest("hex"), bytes }));
  });
}

// Chemins des paliers additionnels (jurisprudence) déclarés par le manifeste Cœur
// ACTIF, lus depuis le JSON brut. Chaque segment est validé (minuscules/chiffres/
// tiret, ≤80) AVANT toute utilisation → pas de traversal. Manifeste absent/illisible
// ou sans paliers → tableau vide.
async function readActiveCoreTierPaths(activeDir: string): Promise<string[]> {
  let raw: string;
  try {
    raw = await readFile(join(activeDir, "manifest.json"), "utf8");
  } catch {
    return [];
  }
  let parsed: { additionalTiers?: unknown };
  try {
    parsed = JSON.parse(raw) as { additionalTiers?: unknown };
  } catch {
    return [];
  }
  if (!Array.isArray(parsed.additionalTiers)) return [];
  const paths: string[] = [];
  for (const entry of parsed.additionalTiers) {
    const path = (entry as { path?: unknown })?.path;
    if (typeof path === "string" && /^[a-z0-9-]{1,80}$/.test(path)) paths.push(path);
  }
  return paths;
}

// Déplace un palier additionnel DÉJÀ installé (ex. jurisprudence) de l'ancien
// actif (rollbackDir) vers le nouvel actif, en préservant son manifeste signé +
// son install-record — pour que le client NE re-télécharge PAS un palier
// multi-Go inchangé lors d'une simple MAJ du Cœur. Best-effort : un palier
// absent/incomplet, ou une destination déjà présente, saute le report (le palier
// sera (re)installé normalement par installAdditionalTiers).
async function carryOverInstalledTier(
  rollbackDir: string,
  activeDir: string,
  tierPath: string,
): Promise<void> {
  const src = safeJoin(rollbackDir, tierPath, "legal pack tier");
  const dst = safeJoin(activeDir, tierPath, "legal pack tier");
  try {
    await stat(join(src, "install-record.json"));
  } catch {
    return; // palier absent/incomplet dans l'ancien actif → rien à reporter
  }
  try {
    await stat(dst);
    return; // destination déjà présente (inattendu pour un staging Cœur-seul) → on laisse
  } catch {
    // destination absente → on reporte
  }
  try {
    await rename(src, dst);
  } catch {
    // Échec du déplacement (ex. EXDEV/EPERM) : on dégrade vers un re-téléchargement
    // du palier par installAdditionalTiers plutôt que de faire échouer l'activation
    // ALORS QUE le Cœur est déjà promu (état incohérent). Best-effort de bout en bout.
  }
}

// Version du palier installé (lue depuis son install-record.json), ou null si le
// palier n'est pas encore installé. Sert au skip-if-current de installSingleTier.
async function readTierInstalledVersion(tierActiveDir: string): Promise<string | null> {
  try {
    const parsed = JSON.parse(await readFile(join(tierActiveDir, "install-record.json"), "utf8")) as {
      version?: unknown;
    };
    return typeof parsed.version === "string" ? parsed.version : null;
  } catch {
    return null;
  }
}

async function readInstalledLegalPack(
  dataRoot: string,
  jurisdictionId: JurisdictionId,
): Promise<InstalledLegalPackRecord | null> {
  const installRecordPath = join(dataRoot, "legal-knowledge", "active", jurisdictionId, "install-record.json");
  try {
    const parsed = JSON.parse(await readFile(installRecordPath, "utf8")) as Partial<InstalledLegalPackRecord>;
    if (
      parsed.packId === undefined ||
      parsed.jurisdictionId !== jurisdictionId ||
      parsed.version === undefined ||
      parsed.activeDir === undefined ||
      parsed.installedAt === undefined
    ) {
      return null;
    }
    return {
      packId: parsed.packId,
      jurisdictionId,
      version: parsed.version,
      activeDir: parsed.activeDir,
      installedAt: parsed.installedAt,
      previousVersion: parsed.previousVersion ?? null,
      ...(await readInstalledManifest(dirname(installRecordPath), jurisdictionId).catch(() => null)),
    };
  } catch {
    return null;
  }
}

async function readInstalledManifest(
  activeDir: string,
  jurisdictionId: JurisdictionId,
): Promise<Pick<InstalledLegalPackRecord, "generatedAt" | "coverage" | "sourceSnapshot"> | null> {
  const manifest = parseLegalPackManifest(JSON.parse(await readFile(join(activeDir, "manifest.json"), "utf8")));
  if (manifest.jurisdictionId !== jurisdictionId) return null;
  return {
    generatedAt: manifest.generatedAt,
    coverage: manifest.coverage,
    sourceSnapshot: manifest.sourceSnapshot,
  };
}

function extractSignedManifest(input: unknown): SignedManifestEnvelope {
  if (input === null || typeof input !== "object") {
    throw new Error("legal pack manifest response is invalid");
  }
  const record = input as Record<string, unknown>;
  if (typeof record.signature !== "string" || record.signature.length === 0) {
    throw new Error("legal pack manifest signature is required");
  }
  if ("manifest" in record) {
    return { manifest: record.manifest, signature: record.signature };
  }
  const { signature: _signature, ...manifest } = record;
  return { manifest, signature: record.signature };
}

/** Parse a `{ manifest, signature }` delta envelope (the builder's `manifest.signed.json`). */
function extractSignedDeltaManifest(input: unknown): { manifest: DeltaManifest; signature: string } {
  if (input === null || typeof input !== "object") {
    throw new Error("legal pack delta manifest response is invalid");
  }
  const record = input as Record<string, unknown>;
  if (typeof record.signature !== "string" || record.signature.length === 0) {
    throw new Error("legal pack delta manifest signature is required");
  }
  return { manifest: parseDeltaManifest(record.manifest), signature: record.signature };
}

/** Parse a `delta/index.json` body into a `DeltaIndex`; throws on a malformed shape. */
function parseDeltaIndex(input: unknown): DeltaIndex {
  if (input === null || typeof input !== "object") throw new Error("legal pack delta index is invalid");
  const deltas = (input as Record<string, unknown>).deltas;
  if (!Array.isArray(deltas)) throw new Error("legal pack delta index is invalid");
  return {
    deltas: deltas.map((entry) => {
      const record = expectObject(entry, "delta index entry");
      const path = expectNonEmptyString(record.path, "delta.path");
      // Anti-traversal : cohérent avec les artefacts (refuse ../, backslash, absolu, scheme).
      if (isUnsafeArtifactPath(path)) throw new Error("delta.path is unsafe");
      return {
        fromVersion: expectNonEmptyString(record.fromVersion, "delta.fromVersion"),
        toVersion: expectNonEmptyString(record.toVersion, "delta.toVersion"),
        path,
      };
    }),
  };
}

function buildPackUrl(repositoryBaseUrl: string, jurisdictionId: JurisdictionId, relativePath: string): string {
  const encodedPath = relativePath
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${repositoryBaseUrl}/${encodeURIComponent(jurisdictionId)}/${encodedPath}`;
}

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

interface LegalPackManifest {
  packId: string;
  jurisdictionId: JurisdictionId;
  version: string;
  generatedAt: string;
  minAppVersion: string;
  coverage: LegalPackCoverage;
  sourceSnapshot: Array<{
    sourceId: string;
    checkedAt: string;
    upstreamVersion: string;
  }>;
  // When true, the pack ships its four large artifacts gzip-compressed and NO
  // bundled search.sqlite: the runtime gunzips them and builds the FTS index
  // client-side. Preserved here so (a) the manifest signature verifies over the
  // same canonical bytes the builder signed, and (b) it is in scope at install.
  clientSearchIndex?: boolean;
  // Index `search.sqlite` livré DÉJÀ CHIFFRÉ par le serveur (clé pack fixe) : le
  // client le lit tel quel, sans build ni rekey in-place. Préservé ici (en scope à
  // l'install + signé). Absent = pack legacy (plaintext, chiffré côté client).
  encrypted?: boolean;
  // Tiering (plan fast-install Phase 3) : `tier` = palier de ce pack ; le manifeste
  // Cœur porte `additionalTiers` listant les paliers (jurisprudence) à installer en
  // fond. Préservés ici (en scope à l'install + signés). Absents = pack mono.
  tier?: "core" | "case_law";
  additionalTiers?: Array<{ tier: "core" | "case_law"; path: string }>;
  artifacts: LegalPackArtifact[];
}

function defaultPlanLegalPackUpdate(input: Parameters<PlanLegalPackUpdate>[0]): LegalPackUpdatePlan {
  // Vérifier la signature sur le manifeste BRUT (input.remote, tel que reçu = tel
  // que signé), PAS sur le parsé : parseLegalPackManifest peut stripper des champs
  // optionnels récents (ex. `additionalTiers` du Cœur tiered) dans le contexte
  // bundlé (esbuild) → canonical ≠ octets signés → faux « signature invalid » qui
  // bloque toute install d'un pack tiered. La signature couvre les octets bruts :
  // on les vérifie d'abord, puis on parse pour la validation de structure.
  if (!verifyManifestSignature(input.remote as LegalPackManifest, input.signature, input.signaturePublicKey)) {
    throw new Error("legal pack signature invalid");
  }
  const remote = parseLegalPackManifest(input.remote);
  assertComparableVersion(input.currentAppVersion, "current app version");
  if (comparePackVersions(input.currentAppVersion, remote.minAppVersion) < 0) {
    throw new Error(`legal pack requires app version ${remote.minAppVersion}`);
  }

  if (input.installed === null) {
    return {
      action: "install",
      packId: remote.packId,
      jurisdictionId: remote.jurisdictionId,
      targetVersion: remote.version,
      rollbackVersion: null,
      stagingDirName: stagingDirName(remote),
      artifacts: remote.artifacts,
      artifactCount: remote.artifacts.length,
      totalBytes: totalArtifactBytes(remote),
      reason: "no local legal pack installed",
    };
  }
  if (input.installed.packId !== remote.packId || input.installed.jurisdictionId !== remote.jurisdictionId) {
    throw new Error("legal pack jurisdiction mismatch");
  }
  assertComparableVersion(input.installed.version, "installed legal pack version");

  if (comparePackVersions(remote.version, input.installed.version) > 0) {
    return {
      action: "update",
      packId: remote.packId,
      jurisdictionId: remote.jurisdictionId,
      targetVersion: remote.version,
      rollbackVersion: input.installed.version,
      stagingDirName: stagingDirName(remote),
      artifacts: remote.artifacts,
      artifactCount: remote.artifacts.length,
      totalBytes: totalArtifactBytes(remote),
      reason: `remote ${remote.version} is newer than local ${input.installed.version}`,
    };
  }

  return {
    action: "none",
    packId: remote.packId,
    jurisdictionId: remote.jurisdictionId,
    targetVersion: input.installed.version,
    rollbackVersion: null,
    stagingDirName: null,
    artifacts: [],
    artifactCount: 0,
    totalBytes: 0,
    reason: "local legal pack is current",
  };
}

function parseLegalPackManifest(input: unknown): LegalPackManifest {
  const record = expectObject(input, "legal pack manifest");
  const manifest: LegalPackManifest = {
    packId: expectSafePackId(record.packId),
    jurisdictionId: expectJurisdictionId(record.jurisdictionId),
    version: expectPackVersion(record.version),
    generatedAt: expectDateTime(record.generatedAt, "generatedAt"),
    minAppVersion: expectAppVersion(record.minAppVersion),
    coverage: expectCoverage(record.coverage),
    sourceSnapshot: expectArray(record.sourceSnapshot, "sourceSnapshot").map((entry) => {
      const source = expectObject(entry, "source snapshot");
      return {
        sourceId: expectNonEmptyString(source.sourceId, "sourceId"),
        checkedAt: expectDateTime(source.checkedAt, "checkedAt"),
        upstreamVersion: expectNonEmptyString(source.upstreamVersion, "upstreamVersion"),
      };
    }),
    artifacts: expectArray(record.artifacts, "artifacts").map((entry) => {
      const artifact = expectObject(entry, "artifact");
      const parsed: LegalPackArtifact = {
        path: expectSafeArtifactPath(artifact.path),
        sha256: expectSha256(artifact.sha256),
        bytes: expectNonNegativeInteger(artifact.bytes, "bytes"),
        role: expectArtifactRole(artifact.role),
      };
      // Sidecars gzip : préservés UNIQUEMENT quand présents (un champ `undefined`
      // empoisonnerait canonicalJson et casserait la vérif de signature), validés
      // comme le builder les a signés. Cf. LegalPackArtifact.
      if (artifact.uncompressedSha256 !== undefined) {
        parsed.uncompressedSha256 = expectSha256(artifact.uncompressedSha256);
      }
      if (artifact.uncompressedBytes !== undefined) {
        parsed.uncompressedBytes = expectNonNegativeInteger(artifact.uncompressedBytes, "uncompressedBytes");
      }
      return parsed;
    }),
  };
  // Optional flag, preserved only when present-and-boolean so the canonical
  // signature bytes match the builder (an `undefined` property would otherwise
  // poison canonicalJson). `expectBoolean` rejects a non-boolean value.
  if (record.clientSearchIndex !== undefined) {
    manifest.clientSearchIndex = expectBoolean(record.clientSearchIndex, "clientSearchIndex");
  }
  if (record.encrypted !== undefined) {
    manifest.encrypted = expectBoolean(record.encrypted, "encrypted");
  }
  if (manifest.sourceSnapshot.length === 0) throw new Error("legal pack source snapshot is required");
  if (manifest.artifacts.length === 0) throw new Error("legal pack artifacts are required");
  return manifest;
}

/** Test-only : expose le parseur de manifeste (préservation du flag `encrypted`). */
export const __test__parseLegalPackManifest = parseLegalPackManifest;

/** Test-only : expose le chiffrement des index actifs (no-op sur index déjà chiffré). */
export const __test__encryptActivePackIndexes = encryptActivePackIndexes;

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
}

function verifyManifestSignature(manifest: LegalPackManifest, signature: string, publicKeyPem: string): boolean {
  if (publicKeyPem.trim().length === 0 || !isEd25519Signature(signature)) return false;
  try {
    return cryptoVerify(null, Buffer.from(canonicalJson(manifest), "utf8"), publicKeyPem, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

async function validateStagedPack(input: {
  packDir: string;
  manifest: LegalPackManifest;
  signature: string;
  signaturePublicKey: string;
  validateLegalPackDirectory?: ValidateLegalPackDirectory;
}): Promise<{ valid: boolean; errors: string[] }> {
  const errors: string[] = [];
  // Vérifier la signature sur le manifeste BRUT posé sur disque (packDir/manifest.json,
  // tel que signé, avec additionalTiers), PAS sur `input.manifest` parsé : le parse zod
  // strippe additionalTiers dans le bundle → canonical ≠ signé → faux « signature
  // invalid ». Repli sur le parsé si la relecture échoue.
  let rawManifest: unknown = input.manifest;
  try {
    const rawJson = JSON.parse(await readFile(join(input.packDir, "manifest.json"), "utf8")) as Record<
      string,
      unknown
    >;
    // Retirer la clé `signature` sans binding inutilisé (lint --max-warnings=0).
    const withoutSignature: Record<string, unknown> = { ...rawJson };
    delete withoutSignature.signature;
    rawManifest = withoutSignature;
  } catch {
    // garde le manifeste parsé en repli
  }
  if (
    !verifyManifestSignature(
      rawManifest as Parameters<typeof verifyManifestSignature>[0],
      input.signature,
      input.signaturePublicKey,
    )
  ) {
    errors.push("manifest signature invalid");
  }
  for (const artifact of input.manifest.artifacts) {
    const artifactPath = safeJoin(input.packDir, artifact.path, "legal pack artifact");
    try {
      const downloaded = await fileArtifactStats(artifactPath);
      await assertDownloadedArtifactStats(artifactPath, downloaded, artifact);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  const validateLegalPackDirectory = input.validateLegalPackDirectory ?? (await loadCanonicalValidateLegalPackDirectory());
  const canonicalValidation = await validateLegalPackDirectory({
    packDir: input.packDir,
    signature: input.signature,
    signaturePublicKey: input.signaturePublicKey,
  });
  errors.push(...canonicalValidation.errors);
  return { valid: errors.length === 0, errors };
}

async function loadCanonicalValidateLegalPackDirectory(): Promise<ValidateLegalPackDirectory> {
  for (const bundlePath of legalPackValidatorBundleCandidates()) {
    try {
      const bundled = require(bundlePath) as { validateLegalPackDirectory?: unknown };
      if (typeof bundled.validateLegalPackDirectory !== "function") {
        throw new Error(`legal pack validator bundle missing validateLegalPackDirectory export: ${bundlePath}`);
      }
      return bundled.validateLegalPackDirectory as ValidateLegalPackDirectory;
    } catch (error) {
      if (!isModuleNotFoundForPath(error, bundlePath)) throw error;
    }
  }

  // Fallback : aucun bundle .cjs lean trouvé → on utilise l'implémentation
  // canonique déjà importée statiquement depuis @praxia/legal-knowledge.
  // (Auparavant : Function("return import(specifier)") pour un import ESM
  // dynamique — implied-eval inutile : le paquet est déjà importé en tête de
  // fichier et inliné par esbuild au build du main Electron.)
  return canonicalValidateLegalPackDirectory;
}

function legalPackValidatorBundleCandidates(): string[] {
  return [
    join(__dirname, "legal-pack-validator.cjs"),
    resolve(__dirname, "../dist-electron/legal-pack-validator.cjs"),
  ];
}

function isModuleNotFoundForPath(error: unknown, path: string): boolean {
  if (!(error instanceof Error) || !("code" in error) || (error as { code?: unknown }).code !== "MODULE_NOT_FOUND") {
    return false;
  }
  return error.message.includes(path);
}

// Fichier plat cible des blocs shardés d'un rôle (paths `shards/...` du
// manifest). Le runtime/RAG ne lit QUE ces noms plats : après installation le
// pack local est identique à un pack mono, sharded ou pas.
const SHARDED_ROLE_TARGETS: Partial<Record<LegalPackArtifact["role"], string>> = {
  documents: "documents.jsonl",
  index: "chunks.jsonl",
  citations: "citations.jsonl",
  toc: "toc.jsonl",
};

/**
 * Decompress every `.gz` artifact in a staged pack to its plain name, then
 * delete the `.gz`. Runs AFTER sha256/bytes verification (which is done on the
 * compressed bytes) so the active pack ends up with plain `documents.jsonl` etc.
 * that the RAG engine reads directly.
 *
 * Packs shardés (v2) : un rôle peut être porté par N blocs content-addressed
 * sous `shards/{documents,chunks}/`. Chaque bloc est gunzippé en STREAMING et
 * appendu au fichier plat du rôle dans l'ordre des entrées du manifest (= ordre
 * de tri du builder), puis les `.gz` et le répertoire `shards/` sont supprimés.
 * Le cas mono (1 artefact par rôle) passe par le même chemin (groupe de 1).
 * Exportée pour les tests.
 */
export async function decompressGzArtifacts(stagingDir: string, manifest: LegalPackManifest): Promise<void> {
  // Groupes par fichier plat cible, dans l'ordre du manifest (Map = ordre d'insertion).
  const groups = new Map<string, LegalPackArtifact[]>();
  let hasShards = false;
  for (const artifact of manifest.artifacts) {
    if (!artifact.path.endsWith(".gz")) continue;
    let target: string;
    if (artifact.path.startsWith("shards/")) {
      hasShards = true;
      const flat = SHARDED_ROLE_TARGETS[artifact.role];
      if (flat === undefined) throw new Error(`unexpected sharded legal pack artifact role: ${artifact.role} (${artifact.path})`);
      target = flat;
    } else {
      // Mono : comportement historique exact (`documents.jsonl.gz` → `documents.jsonl`).
      target = artifact.path.slice(0, -3);
    }
    const group = groups.get(target);
    if (group) group.push(artifact);
    else groups.set(target, [artifact]);
  }

  // Décompression EN PARALLÈLE des cibles : chaque rôle (documents/chunks/…) écrit
  // un fichier plat DISTINCT, donc aucune contention. Sur multicœur, gunzip est
  // CPU-bound par flux ; lancer les ~4 rôles de front fait passer la durée de
  // « somme des artefacts » à « plus gros artefact » (≈ 2×). L'ordre est conservé
  // À L'INTÉRIEUR d'un groupe (shards appendus en séquence). Sur erreur d'un
  // groupe, on supprime son fichier partiel ; le staging entier sera de toute
  // façon nettoyé/retéléchargé à la prochaine tentative.
  await Promise.all(
    Array.from(groups, async ([target, artifacts]) => {
      const outPath = safeJoin(stagingDir, target, "legal pack artifact");
      try {
        for (const artifact of artifacts) {
          await appendGunzipped(safeJoin(stagingDir, artifact.path, "legal pack artifact"), outPath, artifact.path);
        }
      } catch (error) {
        await rm(outPath, { force: true });
        throw error;
      }
      for (const artifact of artifacts) {
        await rm(safeJoin(stagingDir, artifact.path, "legal pack artifact"), { force: true });
      }
    }),
  );

  if (hasShards) {
    // `rmdir` (non récursif) refuse un répertoire non vide : on ne supprime que
    // des répertoires de shards effectivement vidés, sans risque de perte.
    for (const shardDir of ["shards/documents", "shards/chunks", "shards"]) {
      await rmdir(join(stagingDir, shardDir)).catch(() => undefined);
    }
  }
}

/**
 * Gunzip `gzPath` en streaming et APPEND au fichier plat `outPath` (flags "a",
 * jamais tout le bloc en RAM). Les writers du builder terminent chaque bloc JSONL
 * par `\n` ; défensif : si un bloc JSONL décompressé ne finit pas par `\n`, on
 * l'ajoute pour ne pas coller deux lignes JSONL de blocs adjacents.
 *
 * ⚠️ Le séparateur `\n` ne s'applique QU'AUX cibles JSONL (`*.jsonl`). Un artefact
 * BINAIRE comme `search.sqlite` (rôle `search_index`, index FTS prébuild) ne doit
 * JAMAIS recevoir d'octet en plus : sinon le fichier décompressé ne correspond plus
 * à `uncompressedSha256`/`uncompressedBytes` du manifest et la gate d'intégrité
 * runtime (`verifyInstalledPackIntegrity`) rejette le pack. (Ces artefacts sont
 * toujours mono — un seul bloc — donc aucun séparateur n'est nécessaire.)
 */
async function appendGunzipped(gzPath: string, outPath: string, artifactPath: string): Promise<void> {
  const isJsonlTarget = outPath.endsWith(".jsonl");
  let lastByte: number | null = null;
  const gunzip = createGunzip();
  gunzip.on("data", (chunk: Buffer) => {
    if (chunk.length > 0) lastByte = chunk[chunk.length - 1] ?? lastByte;
  });
  try {
    await pipeline(createReadStream(gzPath), gunzip, createWriteStream(outPath, { flags: "a" }));
  } catch (error) {
    if (error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`legal pack artifact missing on disk: ${artifactPath}`);
    }
    throw error;
  }
  if (isJsonlTarget && lastByte !== null && lastByte !== 0x0a) await appendFile(outPath, "\n");
}

async function assertDownloadedArtifactStats(
  artifactPath: string,
  downloaded: DownloadedArtifact,
  artifact: LegalPackArtifact,
): Promise<void> {
  const fileStat = await stat(artifactPath);
  if (downloaded.sha256 !== artifact.sha256) throw new Error(`sha256 mismatch: ${artifact.path}`);
  if (downloaded.bytes !== artifact.bytes || fileStat.size !== artifact.bytes) {
    throw new Error(`byte size mismatch: ${artifact.path}`);
  }
}

async function pathExists(p: string): Promise<boolean> {
  return (await stat(p).catch(() => null)) !== null;
}

/**
 * Chiffre EN PLACE tous les `search.sqlite` d'un pack actif : le Cœur
 * (`active/<jid>/search.sqlite`) + chaque palier additionnel
 * (`active/<jid>/<tierPath>/search.sqlite`). Idempotent (un index déjà chiffré
 * est un no-op). `encryptLegalPackDbInPlace` est synchrone (better-sqlite3).
 */
async function encryptActivePackIndexes(activeDir: string, keyHex: string): Promise<void> {
  const core = join(activeDir, "search.sqlite");
  if (await pathExists(core)) encryptLegalPackDbInPlace(core, keyHex);
  for (const tierPath of await readActiveCoreTierPaths(activeDir)) {
    const tierIndex = join(activeDir, tierPath, "search.sqlite");
    if (await pathExists(tierIndex)) encryptLegalPackDbInPlace(tierIndex, keyHex);
  }
}

async function activateStagedLegalPack(input: {
  dataRoot: string;
  stagingDir: string;
  manifest: LegalPackManifest;
  onInstallPhase?: (phase: "decompress" | "index", version: string) => void;
}): Promise<InstalledLegalPackRecord> {
  const root = join(input.dataRoot, "legal-knowledge");
  const stagingRoot = join(root, "staging");
  const stagingDir = resolve(input.stagingDir);
  assertInside(stagingDir, stagingRoot, "legal pack staging directory");

  const activeRoot = join(root, "active");
  const activeDir = join(activeRoot, input.manifest.jurisdictionId);
  const rollbackRoot = join(root, "rollback", input.manifest.jurisdictionId);
  const previous = await readInstalledLegalPack(input.dataRoot, input.manifest.jurisdictionId);

  await mkdir(activeRoot, { recursive: true });
  await mkdir(rollbackRoot, { recursive: true });

  let rollbackDir: string | null = null;
  if (previous !== null) {
    rollbackDir = join(rollbackRoot, previous.version);
    await rm(rollbackDir, { recursive: true, force: true });
    await rename(activeDir, rollbackDir);
  } else {
    await rm(activeDir, { recursive: true, force: true });
  }

  await rename(stagingDir, activeDir);

  // Préserve les paliers additionnels DÉJÀ installés (ex. jurisprudence) lors
  // d'une MAJ du Cœur. Le staging ne contient QUE le Cœur → sans ce report, le
  // palier (multi-Go) ne resterait que dans rollback et installAdditionalTiers le
  // re-téléchargerait alors qu'il n'a pas changé. On lit les paliers depuis le
  // JSON BRUT du Cœur fraîchement activé (le parse strippe additionalTiers), puis
  // on déplace chacun de rollbackDir → activeDir. installAdditionalTiers re-vérifie
  // ensuite la version de chaque palier côté serveur et ne re-télécharge que ceux
  // qui ont réellement changé.
  if (rollbackDir !== null) {
    for (const tierPath of await readActiveCoreTierPaths(activeDir)) {
      await carryOverInstalledTier(rollbackDir, activeDir, tierPath);
    }
  }

  // Packs that ship no bundled search.sqlite (clientSearchIndex) get their FTS
  // index built locally from the decompressed chunks.jsonl. Best-effort: on any
  // failure the runtime falls back to streaming chunks.jsonl, so the install is
  // never blocked by an index build error.
  if (input.manifest.clientSearchIndex) {
    try {
      input.onInstallPhase?.("index", input.manifest.version);
      await buildLegalSearchSqliteFromChunks(join(activeDir, "chunks.jsonl"), join(activeDir, "search.sqlite"));
    } catch (error) {
      console.error("[legal-pack] client-side search index build failed:", error);
    }
  }

  // Chiffrement au repos (anti-copie) : ré-encoder le search.sqlite décompressé
  // (ou fraîchement buildé) avec la clé du coffre. Best-effort : sans clé (cas
  // théorique d'un activate hors backend), on laisse le plaintext — le sweep de
  // boot (main.ts) le migrera dès qu'une clé est disponible. Couvre AUSSI les
  // index des paliers additionnels reportés (jurisprudence).
  try {
    // Pack chiffré-serveur : l'index est DÉJÀ chiffré avec la clé PACK fixe → on
    // passe cette clé pour que encryptLegalPackDbInPlace ouvre, vérifie et no-op
    // (byte-identique). Passer la clé COFFRE ferait échouer l'ouverture d'un index
    // chiffré-clé-pack (throw « not readable with the provided key »). Pack legacy
    // (plaintext) : clé coffre, chiffrement in-place comme avant.
    const keyHex =
      input.manifest.encrypted === true ? resolveKnowledgePackKeyHex() : resolveLegalPackKeyHex();
    if (keyHex !== null) {
      await encryptActivePackIndexes(activeDir, keyHex);
    }
  } catch (error) {
    console.error("[legal-pack] encryption-at-rest failed (will retry at boot):", error);
  }

  // Réchauffe l'index offset des documents (id → position dans documents.jsonl)
  // PENDANT l'install (barre de progression visible) au lieu du 1er clic sur un
  // document : sans ça, ouvrir un document scannait les ~20 Go de documents.jsonl
  // et hangait 1-6 min. Best-effort : un échec laisse le runtime reconstruire au
  // 1er accès (comportement d'avant), l'install n'est jamais bloquée.
  try {
    await ensureLegalDocumentOffsetIndex(activeDir);
  } catch (error) {
    console.error("[legal-pack] document offset index warm-up failed:", error);
  }

  // Idem pour l'index du SOMMAIRE (toc.jsonl ~745 Mo) : sans réchauffage, la 1re
  // ouverture de la bibliothèque par session reconstruisait l'arbre depuis le
  // gros fichier (sommaire lent). Le sidecar persisté rend les accès suivants
  // instantanés ; on le construit ici pendant l'install. Best-effort.
  try {
    await ensureLegalLibraryTocIndex(activeDir);
  } catch (error) {
    console.error("[legal-pack] toc index warm-up failed:", error);
  }

  // Stats de la bibliothèque (documents par type de source) : le GROUP BY sur
  // le vrai index coûte ~80 s → calculé ici une fois par version de pack, puis
  // servi instantanément par l'endpoint /stats. Best-effort.
  try {
    await ensureLegalLibraryStatsSidecar(activeDir);
  } catch (error) {
    console.error("[legal-pack] failed to compute library stats sidecar:", error);
  }

  const record: InstalledLegalPackRecord = {
    packId: input.manifest.packId,
    jurisdictionId: input.manifest.jurisdictionId,
    version: input.manifest.version,
    activeDir,
    installedAt: new Date().toISOString(),
    previousVersion: previous?.version ?? null,
    generatedAt: input.manifest.generatedAt,
    coverage: input.manifest.coverage,
    sourceSnapshot: input.manifest.sourceSnapshot,
  };
  await writeFile(join(activeDir, "install-record.json"), JSON.stringify(record, null, 2), "utf8");
  return record;
}

function stagingDirName(manifest: LegalPackManifest): string {
  return `${manifest.packId}-${manifest.version}.staging`;
}

function totalArtifactBytes(manifest: LegalPackManifest): number {
  return manifest.artifacts.reduce((sum, artifact) => sum + artifact.bytes, 0);
}

function comparePackVersions(left: string, right: string): number {
  const leftParts = left.split(".").map((part) => Number(part));
  const rightParts = right.split(".").map((part) => Number(part));
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function assertComparableVersion(version: string, label: string): void {
  if (version.length === 0 || version.split(".").some((part) => part.length === 0)) {
    throw new Error(`invalid ${label}`);
  }
  for (const part of version.split(".")) {
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0) throw new Error(`invalid ${label}`);
  }
}

function safeJoin(root: string, relativePath: string, label: string): string {
  const target = resolve(root, relativePath);
  if (isUnsafeArtifactPath(relativePath)) throw new Error(`${label} path is unsafe`);
  assertInside(target, root, label);
  return target;
}

function assertInside(childPath: string, parentPath: string, label: string): void {
  const parent = resolve(parentPath);
  const child = resolve(childPath);
  const rel = relative(parent, child);
  if (rel !== "" && !rel.startsWith("..") && !rel.startsWith("/")) return;
  throw new Error(`${label} must be inside Praxia legal knowledge storage`);
}

function expectObject(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} is invalid`);
  return value as Record<string, unknown>;
}

function expectArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label} is invalid`);
  return value;
}

function expectNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) throw new Error(`${label} is required`);
  return value;
}

function expectSafePackId(value: unknown): string {
  const id = expectNonEmptyString(value, "packId");
  if (!/^[a-z0-9-]{1,80}$/.test(id)) throw new Error("packId is invalid");
  return id;
}

function expectJurisdictionId(value: unknown): JurisdictionId {
  if (value === "FR" || value === "CA-FED" || value === "CA-QC" || value === "US-FED" || value === "US-CA" || value === "US-NY") {
    return value;
  }
  throw new Error("jurisdictionId is invalid");
}

// YYYY.MM.DD, avec un 4e segment optionnel (build, ≤ 9 chiffres). Forme « plate »
// par alternance (aucun quantificateur imbriqué) → star-height 1, pas de
// backtracking catastrophique (ReDoS). Sémantique identique à l'ancien
// /^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?$/ hormis le `+` désormais borné.
const PACK_VERSION_RE = /^\d{4}\.\d{2}\.\d{2}$|^\d{4}\.\d{2}\.\d{2}\.\d{1,9}$/;
const NUMERIC_SEGMENT_RE = /^\d+$/;

function expectPackVersion(value: unknown): string {
  const version = expectNonEmptyString(value, "version");
  if (!PACK_VERSION_RE.test(version)) throw new Error("version is invalid");
  return version;
}

function expectAppVersion(value: unknown): string {
  const version = expectNonEmptyString(value, "minAppVersion");
  // semver-like : 3 segments numériques (non vides) ou plus. Validé par split +
  // test par segment (un seul `\d+`, star-height 1) plutôt qu'une regex à
  // quantificateurs imbriqués (signalée ReDoS, et impossible à borner « 3+ »
  // sans backtracking). Sémantique identique à /^\d+(?:\.\d+){2,}$/.
  const segments = version.split(".");
  const valid = segments.length >= 3 && segments.every((segment) => NUMERIC_SEGMENT_RE.test(segment));
  if (!valid) throw new Error("minAppVersion is invalid");
  return version;
}

function expectDateTime(value: unknown, label: string): string {
  const text = expectNonEmptyString(value, label);
  if (Number.isNaN(Date.parse(text))) throw new Error(`${label} is invalid`);
  return text;
}

function expectSafeArtifactPath(value: unknown): string {
  const artifactPath = expectNonEmptyString(value, "artifact.path");
  if (isUnsafeArtifactPath(artifactPath)) throw new Error("artifact.path is invalid");
  return artifactPath;
}

function expectSha256(value: unknown): string {
  const sha256 = expectNonEmptyString(value, "sha256");
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error("sha256 is invalid");
  return sha256;
}

function expectNonNegativeInteger(value: unknown, label: string): number {
  if (!Number.isInteger(value) || (value as number) < 0) throw new Error(`${label} is invalid`);
  return value as number;
}

function expectBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${label} is invalid`);
  return value;
}

function expectArtifactRole(value: unknown): LegalPackArtifact["role"] {
  if (
    value === "metadata" ||
    value === "index" ||
    value === "citations" ||
    value === "toc" ||
    value === "documents" ||
    value === "connector_config" ||
    value === "search_index"
  ) {
    return value;
  }
  throw new Error("artifact.role is invalid");
}

function expectCoverage(value: unknown): LegalPackCoverage {
  const coverage = expectObject(value, "coverage");
  return {
    label: expectNonEmptyString(coverage.label, "coverage.label"),
    canonicalNotice: expectNonEmptyString(coverage.canonicalNotice, "coverage.canonicalNotice"),
    jurisdictions: expectArray(coverage.jurisdictions, "coverage.jurisdictions").map(expectJurisdictionId),
    sourceKinds: expectArray(coverage.sourceKinds, "coverage.sourceKinds").map(expectSourceKind),
  };
}

function expectSourceKind(value: unknown): LegalPackCoverage["sourceKinds"][number] {
  if (
    value === "statute" ||
    value === "case_law" ||
    value === "regulation" ||
    value === "administrative_guidance" ||
    value === "convention" ||
    value === "constit"
  ) {
    return value;
  }
  throw new Error("coverage.sourceKinds is invalid");
}

function isUnsafeArtifactPath(artifactPath: string): boolean {
  return (
    artifactPath.includes("..") ||
    artifactPath.includes("\\") ||
    isAbsolute(artifactPath) ||
    win32.isAbsolute(artifactPath) ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/.test(artifactPath)
  );
}

function isEd25519Signature(signature: string): boolean {
  if (signature.length === 0 || signature.length % 4 !== 0) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signature)) return false;
  return Buffer.from(signature, "base64").length === 64;
}
