import { createContext, createElement, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { LegalPackInstallProgress, ModelInstallProgress } from "../praxia-bridge";
import { estPhraseLisible } from "../lib/api/user-message";

/**
 * Le processus principal compose le message d'échec, parfois avec la cause technique en fin de phrase
 * (« … a échoué : ENOSPC… ») : seule une phrase lisible s'affiche, sinon un texte générique.
 */
function packMessage(message: string | undefined): string {
  return estPhraseLisible(message) ? message.trim() : "L'installation de la bibliothèque juridique a échoué. Réessayez.";
}

export interface ModelDownloadState {
  /** Progression AGRÉGÉE (moyenne) des modèles IA encore en téléchargement. */
  percent: number;
  /** Nombre de modèles en vol (le modèle de conversation et l'embed bge-m3 peuvent
   *  se télécharger en même temps sur le même flux Ollama). */
  count: number;
  /** Secondes restantes estimées — seulement quand UN seul modèle est en vol. */
  etaSec?: number;
}

/**
 * Agrège plusieurs modèles IA qui se téléchargent EN MÊME TEMPS sur le même flux Ollama
 * (le modèle de conversation + le modèle d'embedding bge-m3 du boot-heal) en UNE
 * progression stable = la moyenne des modèles encore en vol. Sans ça, chaque flux écrase
 * tour à tour le même état et le pourcentage affiché « vibre » entre les deux modèles.
 */
export function aggregateInflightModels(
  inflight: Map<string, number>,
): { percent: number; count: number } | null {
  if (inflight.size === 0) return null;
  let sum = 0;
  for (const pct of inflight.values()) sum += pct;
  return { percent: sum / inflight.size, count: inflight.size };
}

export interface PackDownloadState {
  percent: number;
  /** « download » | « install » | « done » — phase grossière émise par le main. */
  phase: string;
  /** Octets reçus / total (progression continue), si le main les fournit. */
  bytesDownloaded?: number;
  totalBytes?: number;
  /** Secondes restantes estimées (extrapolation linéaire), si calculable. */
  etaSec?: number;
  /** Version réelle du manifeste en cours d'installation (ex. « 2026.06.04 »). */
  version?: string;
}

export interface DownloadProgress {
  model: ModelDownloadState | null;
  pack: PackDownloadState | null;
  /** Vrai 5 s après la fin du pack (badge « prête »). */
  packReady: boolean;
  /** Phase « error » du pack : cause lisible. null = pas d'erreur en cours. */
  packError: string | null;
  /** Masque l'erreur pack (croix du badge). */
  dismissPackError: () => void;
  /** Au moins un téléchargement actif. */
  active: boolean;
}

/**
 * S'abonne aux deux flux de progression natifs (modèle + pack juridique) et en
 * dérive un état unique consommable par plusieurs vues (indicateur TopBar,
 * bannière Bibliothèque). L'ETA du modèle est une extrapolation linéaire depuis
 * le premier échantillon non nul. Bridge absent (dev navigateur) → état vide.
 *
 * INTERNE : ne s'abonne qu'UNE fois, dans le provider monté à la racine. Les vues
 * lisent l'état partagé via `useDownloadProgress()` (contexte) — sinon chaque vue
 * créait sa propre souscription et RATAIT la progression en cours au montage
 * (course : le header capte les events tôt, une vue ouverte ensuite voyait `null`
 * jusqu'au prochain event → l'utilisateur devait rafraîchir).
 */
function useDownloadProgressState(): DownloadProgress {
  const [model, setModel] = useState<ModelDownloadState | null>(null);
  const [pack, setPack] = useState<PackDownloadState | null>(null);
  const [packReady, setPackReady] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);
  // Premier échantillon { tMs, percent } pour extrapoler l'ETA du modèle.
  const modelAnchor = useRef<{ tMs: number; percent: number } | null>(null);
  // Modèles encore en cours de pull (nom -> %), pour agréger les flux concurrents.
  const inflightModels = useRef<Map<string, number>>(new Map());
  // Idem pour le pack, sur les octets (plus précis que le pourcentage).
  const packAnchor = useRef<{ tMs: number; bytes: number } | null>(null);

  useEffect(() => {
    const offModel = window.praxia?.onModelInstallProgress?.((p: ModelInstallProgress) => {
      const map = inflightModels.current;
      const done = p.status === "success" || (p.percent !== undefined && p.percent >= 100);
      if (done) map.delete(p.model);
      else map.set(p.model, p.percent ?? 0);

      const agg = aggregateInflightModels(map);
      if (agg === null) {
        setModel(null);
        modelAnchor.current = null;
        return;
      }
      // ETA seulement quand UN seul modèle est en vol : extrapoler sur une moyenne de
      // plusieurs modèles de tailles différentes n'aurait pas de sens.
      let etaSec: number | undefined;
      const now = Date.now();
      if (agg.count === 1 && agg.percent > 0 && agg.percent < 100) {
        if (modelAnchor.current === null || agg.percent < modelAnchor.current.percent) {
          modelAnchor.current = { tMs: now, percent: agg.percent };
        } else if (agg.percent > modelAnchor.current.percent) {
          const elapsed = (now - modelAnchor.current.tMs) / 1000;
          const gained = agg.percent - modelAnchor.current.percent;
          if (elapsed > 0 && gained > 0) etaSec = Math.round((elapsed / gained) * (100 - agg.percent));
        }
      } else {
        modelAnchor.current = null;
      }
      setModel({
        percent: agg.percent,
        count: agg.count,
        ...(etaSec !== undefined ? { etaSec } : {}),
      });
    });

    const offPack = window.praxia?.onLegalPackInstallProgress?.((p: LegalPackInstallProgress) => {
      // Échec (disque insuffisant, réseau, signature…) : surtout PAS le badge
      // « prête » — l'utilisateur doit voir la cause pour agir.
      if (p.phase === "error") {
        setPack(null);
        setPackError(packMessage(p.message));
        packAnchor.current = null;
        return;
      }
      // Toute progression efface l'erreur précédente (nouvel essai en cours).
      setPackError(null);
      if (p.phase === "done" || p.percent >= 100) {
        setPack(null);
        setPackReady(true);
        packAnchor.current = null;
        return;
      }
      let etaSec: number | undefined;
      if (p.bytesDownloaded !== undefined && p.totalBytes !== undefined && p.totalBytes > 0) {
        const now = Date.now();
        if (packAnchor.current === null || p.bytesDownloaded < packAnchor.current.bytes) {
          packAnchor.current = { tMs: now, bytes: p.bytesDownloaded };
        } else if (p.bytesDownloaded > packAnchor.current.bytes) {
          const elapsed = (now - packAnchor.current.tMs) / 1000;
          const gained = p.bytesDownloaded - packAnchor.current.bytes;
          if (elapsed > 0 && gained > 0) {
            etaSec = Math.round(((p.totalBytes - p.bytesDownloaded) * elapsed) / gained);
          }
        }
      }
      setPack({
        percent: p.percent,
        phase: p.phase,
        ...(p.bytesDownloaded !== undefined ? { bytesDownloaded: p.bytesDownloaded } : {}),
        ...(p.totalBytes !== undefined ? { totalBytes: p.totalBytes } : {}),
        ...(etaSec !== undefined ? { etaSec } : {}),
        ...(p.version !== undefined ? { version: p.version } : {}),
      });
    });

    return () => {
      offModel?.();
      offPack?.();
    };
  }, []);

  useEffect(() => {
    if (!packReady) return;
    const timer = window.setTimeout(() => setPackReady(false), 5000);
    return () => window.clearTimeout(timer);
  }, [packReady]);

  return {
    model,
    pack,
    packReady,
    packError,
    dismissPackError: () => setPackError(null),
    active: model !== null || pack !== null,
  };
}

const EMPTY_PROGRESS: DownloadProgress = {
  model: null,
  pack: null,
  packReady: false,
  packError: null,
  dismissPackError: () => {},
  active: false,
};

const DownloadProgressContext = createContext<DownloadProgress>(EMPTY_PROGRESS);

/**
 * Souscrit UNE seule fois aux flux de progression et partage l'état à tout l'arbre.
 * À monter à la racine (Layout), avec le header — ainsi toute vue ouverte pendant
 * un téléchargement lit l'état courant immédiatement (plus de course au montage).
 */
export function DownloadProgressProvider({ children }: { children: ReactNode }) {
  const value = useDownloadProgressState();
  return createElement(DownloadProgressContext.Provider, { value }, children);
}

/**
 * Lit l'état de progression partagé. Hors provider (test, vue isolée) → état vide
 * stable (jamais de crash). `.ts` volontaire : provider via createElement, pas de JSX.
 */
export function useDownloadProgress(): DownloadProgress {
  return useContext(DownloadProgressContext);
}

/** Formate une durée en restant lisible : « ~45 s », « ~3 min ». */
export function formatEta(sec: number): string {
  if (sec < 60) return `~${Math.max(1, sec)} s`;
  return `~${Math.round(sec / 60)} min`;
}

