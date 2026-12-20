// Espace disque demandé à l'accueil : UNE seule fonction de calcul, PURE (aucun import Node), partagée par
// l'affichage (carte Stockage), le blocage du bouton « Suivant » et la validation du processus principal
// (praxia:choose-storage). Chaque élément dit où il est réellement écrit, pour un détail par disque.
import { PRAXIA_EMBED_MODEL_BYTES } from "./storage-info";

/**
 * RÉSERVE de croissance (affichée « Base et pièces (réserve) »), pas la taille actuelle : la base chiffrée d'un
 * utilisateur neuf pèse environ 664 Ko. On réserve 1 Go pour les affaires, les pièces importées et l'index de
 * recherche qui grossissent avec l'usage, afin de ne pas démarrer sur un disque presque plein.
 */
export const PRAXIA_BASE_STORAGE_BYTES = 1 * 1024 ** 3;

/**
 * Modèle d'anonymisation des noms (GLiNER, ≈ 1,1 Go) : somme exacte des fichiers épinglés dans GLINER_MANIFEST
 * (@praxia/pii-detector, vérifié par un test). Le backend le télécharge dans `~/.praxia/models` (PRAXIA_MODELS_DIR
 * non posé par l'app) : il occupe donc le disque du dossier personnel, pas forcément celui des données.
 */
export const ANONYMIZER_MODEL_BYTES = 1_173_464_600;

/** Où un élément est écrit : le dossier de données choisi, ou le dossier personnel (`~`). */
export type RequirementVolume = "data" | "home";

/** `skipped` : l'étape Modèle a été passée, aucun modèle local n'est téléchargé, donc rien à compter. */
export type ChatModelChoice = { kind: "online" } | { kind: "skipped" } | { kind: "local"; sizeBytes: number };
export type LibraryChoice = "online" | "local";

export type RequirementItemKey = "base" | "embedding" | "anonymizer" | "chat-model" | "library";

export interface RequirementItem {
  key: RequirementItemKey;
  bytes: number;
  volume: RequirementVolume;
  /**
   * Bloque le bouton « Suivant » et `praxia:choose-storage` (spec §3.2) : la base, le modèle de conversation et la
   * bibliothèque locale. bge-m3 et GLiNER ne bloquent pas : téléchargés plus tard, ils ont leur propre contrôle de
   * place (embedModelRequiredFreeBytes, ensureGlinerModel). Ils restent affichés.
   */
  blocking: boolean;
}

export interface StorageRequirement {
  /** Modèle choisi à l'étape Modèle : en ligne ou sur ce Mac. */
  chatModel: ChatModelChoice["kind"];
  library: LibraryChoice;
  items: RequirementItem[];
  /** Affichage : toutes les lignes, bloquantes ou non. */
  byVolume: Record<RequirementVolume, number>;
  totalBytes: number;
  /** Contrôle d'espace : lignes bloquantes seulement. */
  blockingByVolume: Record<RequirementVolume, number>;
}

export function computeStorageRequirement(input: {
  chatModel: ChatModelChoice;
  library: LibraryChoice;
  /**
   * Taille sur disque de la bibliothèque locale d'après le manifeste du pack (estimatePackDiskBytes), quand il est
   * connu. Inconnu (null ou absent) : 0. Aujourd'hui l'étape Stockage passe avant l'étape Bibliothèque et
   * `praxia:choose-storage` n'a pas de manifeste en main : les appelants passent null, et le téléchargement du pack
   * vérifie lui-même sa place (legal-pack-disk).
   */
  localLibraryBytes?: number | null;
}): StorageRequirement {
  const online = input.chatModel.kind === "online";
  const items: RequirementItem[] = [
    { key: "base", bytes: PRAXIA_BASE_STORAGE_BYTES, volume: "data", blocking: true },
    // bge-m3 (recherche dans les pièces) : dossier Ollama du dossier de données (`<données>/ollama/models`).
    { key: "embedding", bytes: PRAXIA_EMBED_MODEL_BYTES, volume: "data", blocking: false },
    // GLiNER (masquage avant envoi) : seulement pour l'IA en ligne, dans le dossier personnel.
    ...(online ? [{ key: "anonymizer" as const, bytes: ANONYMIZER_MODEL_BYTES, volume: "home" as const, blocking: false }] : []),
    // Modèle de conversation : 0 en ligne ou si l'étape a été passée ; sinon sa taille, dans le même dossier Ollama que bge-m3.
    {
      key: "chat-model",
      bytes: input.chatModel.kind === "local" ? Math.max(0, input.chatModel.sizeBytes) : 0,
      volume: "data",
      blocking: true,
    },
    // Bibliothèque : 0 en ligne (rien n'est installé) ; locale, la taille du manifeste si elle est connue, sinon 0.
    {
      key: "library",
      bytes: input.library === "local" ? Math.max(0, input.localLibraryBytes ?? 0) : 0,
      volume: "data",
      blocking: true,
    },
  ];
  const byVolume = { data: 0, home: 0 };
  const blockingByVolume = { data: 0, home: 0 };
  for (const item of items) {
    byVolume[item.volume] += item.bytes;
    if (item.blocking) blockingByVolume[item.volume] += item.bytes;
  }
  return {
    chatModel: input.chatModel.kind,
    library: input.library,
    items,
    byVolume,
    totalBytes: byVolume.data + byVolume.home,
    blockingByVolume,
  };
}

/**
 * Octets bloquants à trouver sur le disque des données : ceux des deux disques si le dossier personnel est sur le
 * même disque (ou inconnu).
 */
export function requiredBytesOnDataVolume(req: StorageRequirement, sameVolume: boolean | null): number {
  return sameVolume === false ? req.blockingByVolume.data : req.blockingByVolume.data + req.blockingByVolume.home;
}

export interface VolumeSpace {
  dataFreeBytes: number;
  /** null : non mesuré (le disque personnel n'est alors pas vérifié). */
  homeFreeBytes: number | null;
  /** null : inconnu, compté comme le même disque (prudence). */
  sameVolume: boolean | null;
}

export type SpaceCheck =
  | { ok: true }
  | { ok: false; volume: RequirementVolume; availableBytes: number; requiredBytes: number };

export function checkStorageSpace(req: StorageRequirement, space: VolumeSpace): SpaceCheck {
  const dataRequired = requiredBytesOnDataVolume(req, space.sameVolume);
  if (space.dataFreeBytes < dataRequired) {
    return { ok: false, volume: "data", availableBytes: space.dataFreeBytes, requiredBytes: dataRequired };
  }
  const homeRequired = req.blockingByVolume.home;
  if (space.sameVolume === false && space.homeFreeBytes !== null && homeRequired > 0 && space.homeFreeBytes < homeRequired) {
    return { ok: false, volume: "home", availableBytes: space.homeFreeBytes, requiredBytes: homeRequired };
  }
  return { ok: true };
}
