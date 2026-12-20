// Approvisionnement du modèle GLiNER : téléchargement depuis la source amont officielle
// (Hugging Face, dépôt + révision ÉPINGLÉS dans GLINER_MANIFEST), reprise d'un téléchargement
// interrompu, vérification taille + SHA-256 de chaque fichier AVANT de le rendre visible.
//
// Sécurité :
//   - URL construite depuis le manifeste uniquement (aucune entrée utilisateur) ;
//   - https seulement ; redirections suivies à la main, limitées aux hôtes Hugging Face ;
//   - fichier écrit en `<nom>.part`, renommé seulement après contrôle SHA-256 : un fichier
//     visible sous son vrai nom est toujours conforme ; écart ⇒ `.part` supprimé, refus ;
//   - aucune donnée client ne transite : seules des requêtes GET de fichiers publics.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { GLINER_MANIFEST, GlinerModelIntegrityError, getCacheDir, type GlinerManifest, type GlinerManifestFile } from "./model-loader.js";

export interface GlinerDownloadProgress {
  /** Octets déjà présents ou reçus, tous fichiers confondus. */
  receivedBytes: number;
  totalBytes: number;
  /** Fichier en cours. */
  file: string;
}

export interface EnsureGlinerModelOptions {
  modelDir?: string;
  manifest?: GlinerManifest;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  onProgress?: (p: GlinerDownloadProgress) => void;
  signal?: AbortSignal;
  /** Coupure si aucun octet n'arrive pendant ce délai. Défaut : 60 s. */
  idleTimeoutMs?: number;
  /** Durée totale maximale du téléchargement. Défaut : 2 h. */
  totalTimeoutMs?: number;
}

export const GLINER_DOWNLOAD_IDLE_TIMEOUT_MS = 60_000;
export const GLINER_DOWNLOAD_TOTAL_TIMEOUT_MS = 2 * 60 * 60_000;

/** Lecteur minimal d'un flux web (types DOM absents de ce paquet). */
interface ChunkReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(reason?: unknown): Promise<void>;
}

/** Téléchargement impossible (réseau, statut HTTP, redirection refusée). */
export class GlinerDownloadError extends Error {
  constructor(message: string) {
    super(`[pii-detector] téléchargement GLiNER : ${message}`);
    this.name = "GlinerDownloadError";
  }
}

const ALLOWED_HOST = /^(?:huggingface\.co|[a-z0-9-]+\.huggingface\.co|[a-z0-9.-]+\.hf\.co)$/u;
const MAX_REDIRECTS = 5;

/** URL officielle d'un fichier du manifeste (révision épinglée, jamais `main`). */
export function glinerFileUrl(manifest: GlinerManifest, file: GlinerManifestFile): string {
  const path = file.path.split("/").map(encodeURIComponent).join("/");
  return `https://huggingface.co/${manifest.repo}/resolve/${manifest.revision}/${path}`;
}

function checkUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "https:" || !ALLOWED_HOST.test(url.hostname)) {
    throw new GlinerDownloadError(`hôte refusé (${url.protocol}//${url.hostname})`);
  }
  return url;
}

async function sizeOf(path: string): Promise<number | null> {
  try {
    const st = await stat(path);
    return st.isFile() ? st.size : null;
  } catch {
    return null;
  }
}

async function hashFile(path: string, hash = createHash("sha256")): Promise<ReturnType<typeof createHash>> {
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash;
}

/** GET avec suivi manuel des redirections (hôtes Hugging Face seulement). */
async function get(
  doFetch: NonNullable<EnsureGlinerModelOptions["fetch"]>,
  start: string,
  headers: Record<string, string>,
  signal: AbortSignal | undefined,
): Promise<Response> {
  let url = checkUrl(start);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let res: Response;
    try {
      res = await doFetch(url.toString(), { method: "GET", headers, redirect: "manual", ...(signal ? { signal } : {}) });
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new GlinerDownloadError("réseau injoignable");
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel();
      if (!location) throw new GlinerDownloadError(`redirection sans destination (${res.status})`);
      url = checkUrl(new URL(location, url).toString());
      continue;
    }
    return res;
  }
  throw new GlinerDownloadError("trop de redirections");
}

/** Télécharge (ou reprend) UN fichier dans `<dest>.part`, vérifie, puis renomme. */
async function downloadFile(
  manifest: GlinerManifest,
  file: GlinerManifestFile,
  dest: string,
  opts: {
    doFetch: NonNullable<EnsureGlinerModelOptions["fetch"]>;
    signal: AbortSignal;
    /** Promesse rejetée dès l'abandon (délai dépassé) : coupe une lecture bloquée. */
    aborted: Promise<never>;
    onBytes: (n: number) => void;
    /** Suspend le délai d'inactivité (vérification SHA-256 locale, pas le réseau). */
    pauseIdle: () => void;
  },
): Promise<void> {
  const part = `${dest}.part`;
  await mkdir(dirname(dest), { recursive: true });
  let have = (await sizeOf(part)) ?? 0;
  if (have > file.size) {
    await rm(part, { force: true });
    have = 0;
  }
  const headers: Record<string, string> = have > 0 ? { Range: `bytes=${have}-` } : {};
  const res = await Promise.race([get(opts.doFetch, glinerFileUrl(manifest, file), headers, opts.signal), opts.aborted]);
  // 416 : la partie déjà reçue est complète (le serveur n'a plus rien à envoyer).
  if (res.status === 416 && have === file.size) {
    await res.body?.cancel();
  } else {
    if (res.status !== 200 && res.status !== 206) {
      await res.body?.cancel();
      throw new GlinerDownloadError(`statut HTTP ${res.status} pour ${file.path}`);
    }
    if (res.status === 200 && have > 0) {
      // Le serveur ignore la reprise : on repart de zéro.
      opts.onBytes(-have);
      have = 0;
    }
    if (!res.body) throw new GlinerDownloadError(`réponse vide pour ${file.path}`);
    const handle = await open(part, have > 0 ? "a" : "w");
    try {
      const reader = (res.body as unknown as { getReader(): ChunkReader }).getReader();
      try {
        for (;;) {
          // Course avec l'abandon : un serveur muet ne bloque jamais la lecture.
          const { done, value } = await Promise.race([reader.read(), opts.aborted]);
          if (done || !value) break;
          have += value.byteLength;
          if (have > file.size) break;
          await handle.write(value);
          opts.onBytes(value.byteLength);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
    } finally {
      await handle.close();
    }
  }
  opts.pauseIdle();
  const size = await sizeOf(part);
  if (size !== file.size) {
    await rm(part, { force: true });
    throw new GlinerModelIntegrityError("size_mismatch", file.path);
  }
  if ((await hashFile(part)).digest("hex") !== file.sha256) {
    await rm(part, { force: true });
    throw new GlinerModelIntegrityError("sha256_mismatch", file.path);
  }
  await rename(part, dest);
}

/** Fichier final déjà conforme (taille + SHA-256) ? Sinon il est retiré. */
async function alreadyValid(dest: string, file: GlinerManifestFile): Promise<boolean> {
  if ((await sizeOf(dest)) !== file.size) return false;
  if ((await hashFile(dest)).digest("hex") === file.sha256) return true;
  await rm(dest, { force: true });
  return false;
}

/**
 * Garantit que le modèle épinglé est présent et conforme dans `modelDir`
 * (défaut `~/.praxia/models/gliner_multi_pii-v1`). Ne télécharge que ce qui manque, reprend
 * un `.part` interrompu. Rejette (`GlinerDownloadError`, `GlinerModelIntegrityError`) sans
 * jamais laisser un fichier non vérifié sous son vrai nom.
 */
export async function ensureGlinerModel(options: EnsureGlinerModelOptions = {}): Promise<void> {
  const manifest = options.manifest ?? GLINER_MANIFEST;
  const modelDir = options.modelDir ?? getCacheDir();
  const doFetch = options.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
  const totalBytes = manifest.files.reduce((n, f) => n + f.size, 0);
  let receivedBytes = 0;
  // Délais : aucun octet pendant `idleTimeoutMs`, ou durée totale dépassée ⇒ abandon.
  const ctrl = new AbortController();
  let rejectAborted!: (err: Error) => void;
  const aborted = new Promise<never>((_, reject) => (rejectAborted = reject));
  aborted.catch(() => undefined);
  const abort = (why: string): void => {
    if (ctrl.signal.aborted) return;
    const err = new GlinerDownloadError(why);
    ctrl.abort(err);
    rejectAborted(err);
  };
  const idleMs = options.idleTimeoutMs ?? GLINER_DOWNLOAD_IDLE_TIMEOUT_MS;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const bump = (): void => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => abort(`aucun octet reçu depuis ${Math.round(idleMs / 1000)} s`), idleMs);
  };
  const totalTimer = setTimeout(() => abort("durée maximale dépassée"), options.totalTimeoutMs ?? GLINER_DOWNLOAD_TOTAL_TIMEOUT_MS);
  const onExternalAbort = (): void => abort("téléchargement annulé");
  options.signal?.addEventListener("abort", onExternalAbort, { once: true });
  try {
  for (const file of manifest.files) {
    const dest = join(modelDir, file.path);
    // Le hachage local (1,16 Go) n'est pas de l'inactivité réseau : délai suspendu.
    clearTimeout(idleTimer);
    if (await alreadyValid(dest, file)) {
      receivedBytes += file.size;
      options.onProgress?.({ receivedBytes, totalBytes, file: file.path });
      continue;
    }
    const start = receivedBytes;
    receivedBytes += (await sizeOf(`${dest}.part`)) ?? 0;
    options.onProgress?.({ receivedBytes, totalBytes, file: file.path });
    bump();
    await downloadFile(manifest, file, dest, {
      doFetch,
      signal: ctrl.signal,
      aborted,
      pauseIdle: () => clearTimeout(idleTimer),
      onBytes: (n) => {
        bump();
        receivedBytes += n;
        options.onProgress?.({ receivedBytes, totalBytes, file: file.path });
      },
    });
    receivedBytes = start + file.size;
    options.onProgress?.({ receivedBytes, totalBytes, file: file.path });
  }
  } catch (err) {
    // Délai dépassé : l'erreur de délai l'emporte sur l'erreur réseau qu'il a provoquée.
    if (ctrl.signal.aborted && ctrl.signal.reason instanceof GlinerDownloadError) throw ctrl.signal.reason;
    throw err;
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }
}
