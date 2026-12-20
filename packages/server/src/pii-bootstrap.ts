// Détecteur GLiNER du PROCESSUS BACKEND (T12). Le backend tourne dans un processus séparé
// du principal Electron (spawn, ELECTRON_RUN_AS_NODE) : l'enregistrement fait dans
// `desktop/electron/gliner-bootstrap.ts` ne le concerne pas. Sans cet appel, la
// pseudonymisation stricte du mode en ligne (OpenRouter) et du serveur juridique REFUSE
// tout envoi (jamais de repli sur la regex seule).
//
// Coût de démarrage nul : constructeur sans I/O ; le modèle local (~1,2 Go, vérifié par
// SHA-256) n'est chargé qu'au premier envoi sortant, puis gardé résident. Si le chat Premium
// sert aussi, le modèle est chargé dans les deux processus (pas de canal IPC backend ↔ principal).
//
// Approvisionnement : modèle absent au premier envoi sortant ⇒ téléchargement en arrière-plan
// depuis Hugging Face (dépôt + révision + SHA-256 épinglés dans GLINER_MANIFEST, reprise d'un
// téléchargement interrompu). Pendant ce temps, mode strict : chaque envoi est REFUSÉ, avec
// l'avancement. `PRAXIA_GLINER_DOWNLOAD=0` désactive le téléchargement automatique.
import { rmSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import {
  detect,
  ensureGlinerModel,
  GlinerModelIntegrityError,
  getCacheDir,
  glinerModelInstalled,
  GlinerDetectorImpl,
  setGlinerDetector,
  type EnsureGlinerModelOptions,
  type GlinerDetectOptions,
  type GlinerDetector,
  type PiiEntity,
} from "@praxia/pii-detector";

export type BackendGlinerState = "ready" | "downloading" | "missing" | "failed";

export interface BackendGlinerStatus {
  state: BackendGlinerState;
  /** Avancement du téléchargement, 0 à 100 (entier). */
  percent: number;
}

export interface BackendGlinerOptions {
  modelDir?: string;
  /** Téléchargeur (tests). `false` : jamais de téléchargement. Défaut : `ensureGlinerModel`. */
  download?: ((options: EnsureGlinerModelOptions) => Promise<void>) | false;
  /** Tests : détecteur réel remplacé (défaut : `GlinerDetectorImpl`). */
  detector?: GlinerDetector;
}

let registered = false;
let modelDir: string | undefined;
let download: BackendGlinerOptions["download"];
let inFlight: Promise<void> | null = null;
let failed = false;
let percent = 0;
let warming: Promise<boolean> | null = null;

/** Texte fixe passé au détecteur pour le charger : écrit ici, jamais tiré d'une affaire. */
export const GLINER_WARMUP_TEXT = "licenciement pour faute grave";

/**
 * Charge le modèle en mémoire à l'avance (20 à 80 s à froid), pour que le premier envoi au serveur juridique n'attende
 * pas. Purement local : une détection sur un texte fixe, aucun appel réseau, aucun téléchargement (modèle absent :
 * sans effet, l'approvisionnement reste celui du premier envoi). Un seul essai par lancement, partagé ; ne lève jamais.
 */
export function warmBackendGlinerDetector(): Promise<boolean> {
  if (!registered || !backendGlinerInstalled()) return Promise.resolve(false);
  // Un échec est retenu jusqu'au redémarrage : pas de relecture du modèle (1,2 Go) à chaque ouverture d'affaire.
  // Le premier envoi réel refait sa propre tentative.
  warming ??= detect(GLINER_WARMUP_TEXT, { requireGliner: true }).then(
    () => true,
    () => false,
  );
  return warming;
}

/**
 * Le modèle GLiNER attendu par ce processus est-il installé (fichiers présents, bonnes
 * tailles) ? Le chargement reste soumis au contrôle SHA-256 complet.
 */
export function backendGlinerInstalled(): boolean {
  return glinerModelInstalled(modelDir ?? getCacheDir());
}

export function backendGlinerStatus(): BackendGlinerStatus {
  if (backendGlinerInstalled()) return { state: "ready", percent: 100 };
  if (inFlight) return { state: "downloading", percent };
  return { state: failed ? "failed" : "missing", percent };
}

/** Lance (une seule fois à la fois) le téléchargement du modèle ; sans effet s'il est là. */
export function startBackendGlinerDownload(): void {
  if (inFlight || download === false || backendGlinerInstalled()) return;
  const run = download ?? ensureGlinerModel;
  failed = false;
  inFlight = run({
    ...(modelDir ? { modelDir } : {}),
    onProgress: (p) => {
      percent = p.totalBytes > 0 ? Math.min(100, Math.floor((p.receivedBytes / p.totalBytes) * 100)) : 0;
    },
  })
    .catch((err: unknown) => {
      failed = true;
      // Nom seul : jamais de chemin ni de contenu.
      console.error(`[pii-bootstrap] téléchargement GLiNER échoué : ${err instanceof Error ? err.name : "erreur"}`);
    })
    .finally(() => {
      inFlight = null;
    });
}

/**
 * Fichier du modèle refusé au chargement (absent, taille ou SHA-256 faux) : supprimé, état
 * `failed`. Le contrôle rapide (tailles) échoue ensuite tout de suite : le 1,16 Go n'est
 * pas rehaché à chaque envoi ; le prochain envoi relance le téléchargement du seul fichier.
 */
function discardCorruptFile(file: string): void {
  const dir = resolve(modelDir ?? getCacheDir());
  const target = resolve(join(dir, file));
  if (target.startsWith(dir + sep)) rmSync(target, { force: true });
  failed = true;
  console.error("[pii-bootstrap] modèle GLiNER corrompu : fichier retiré, nouveau téléchargement au prochain envoi");
}

/** Erreur levée par le détecteur tant que le modèle n'est pas sur le disque. */
export class GlinerNotProvisionedError extends Error {
  constructor(readonly status: BackendGlinerStatus) {
    super(`[pii-bootstrap] modèle GLiNER non installé (${status.state}, ${status.percent} %)`);
    this.name = "GlinerNotProvisionedError";
  }
}

/** Détecteur réel, précédé d'un contrôle de présence qui déclenche le téléchargement. */
class ProvisionedGlinerDetector implements GlinerDetector {
  constructor(private readonly inner: GlinerDetector) {}

  async detect(text: string, threshold: number, options?: GlinerDetectOptions): Promise<PiiEntity[]> {
    if (!backendGlinerInstalled()) {
      startBackendGlinerDownload();
      throw new GlinerNotProvisionedError(backendGlinerStatus());
    }
    try {
      return await this.inner.detect(text, threshold, options);
    } catch (err) {
      if (err instanceof GlinerModelIntegrityError) discardCorruptFile(err.file);
      throw err;
    }
  }

  isReady(): boolean {
    return this.inner.isReady ? this.inner.isReady() : true;
  }
}

/** Enregistre une fois GLiNER à chargement paresseux. `modelDir` : défaut ~/.praxia/models/… */
export function registerBackendGlinerDetector(options: BackendGlinerOptions = {}): void {
  if (registered) return;
  registered = true;
  modelDir = options.modelDir;
  download = process.env["PRAXIA_GLINER_DOWNLOAD"] === "0" ? false : options.download;
  const inner = options.detector ?? new GlinerDetectorImpl(options.modelDir ? { modelDir: options.modelDir } : {});
  setGlinerDetector(new ProvisionedGlinerDetector(inner));
}

/** Tests uniquement : remet l'état du module à zéro. */
export function resetBackendGlinerForTests(): void {
  registered = false;
  modelDir = undefined;
  download = undefined;
  inFlight = null;
  failed = false;
  percent = 0;
  warming = null;
  setGlinerDetector(null);
}
