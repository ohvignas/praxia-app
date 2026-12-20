// État d'accueil lu par le processus principal (IPC praxia:onboarding-state) : la source de vérité n'est plus un
// drapeau du renderer. Le dossier de données vient de storage.json, déjà validé au démarrage
// (loadExistingStorageConfig) ; une base existe si `praxia.db` (base chiffrée du backend, cf. production-context) y
// existe et n'est pas vide.
// L'accueil n'est TERMINÉ que si la base existe ET que la charte est acceptée et finalisée (`finalizedAt` dans
// charter-acceptance.json) : la base est créée à l'étape bibliothèque, avant la charte, donc la base seule ne prouve
// rien (une relance entre les deux ouvrirait l'app sans charte signée).
import { statSync } from "node:fs";
import path from "node:path";

import { parseStored } from "./charter-ipc";
import { CURRENT_CHARTER, type CurrentCharter } from "./charter-current";

export type StatFn = (p: string) => { size: number; isFile(): boolean };

export interface OnboardingState {
  /** Accueil terminé : une base existe dans le dossier configuré ET la charte est finalisée. */
  initialized: boolean;
  /** Une base Praxia existe dans le dossier de données configuré (créée à l'étape bibliothèque, avant la charte). */
  baseExists: boolean;
  /** La charte EN VIGUEUR a été acceptée et l'accueil mené à son terme (`finalizedAt` posé par le principal). */
  charterFinalized: boolean;
  /**
   * Base présente sans clé maître sur ce Mac (ou clé restaurée pas encore prouvée) : écran « Restaurer avec la phrase
   * de récupération ». Jamais de clé neuve sur une base existante.
   */
  restoreRequired: boolean;
  /** Données d'essai (PRAXIA_DEV_USER_DATA_DIR) ou build d'essai : l'emplacement ne se change pas. */
  trialMode: boolean;
}

export function isDatabaseInitialized(dataRoot: string | null, stat: StatFn = statSync): boolean {
  if (dataRoot === null) return false;
  try {
    const st = stat(path.join(dataRoot, "praxia.db"));
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

/**
 * Charte en vigueur finalisée ? `raw` = contenu de charter-acceptance.json (`null` : absent). Fichier corrompu,
 * acceptation incomplète, `finalizedAt` qui n'est pas une date, ou acceptation d'une autre version ou d'un autre texte
 * que la charte en vigueur : non (fail-closed ; une nouvelle charte redemande l'accord).
 */
export function isCharterFinalized(raw: string | null, current: CurrentCharter = CURRENT_CHARTER): boolean {
  const stored = parseStored(raw);
  return (
    stored !== null &&
    stored.version === current.version &&
    stored.textSha256 === current.textSha256 &&
    typeof stored.finalizedAt === "string" &&
    stored.finalizedAt !== "" &&
    !Number.isNaN(Date.parse(stored.finalizedAt))
  );
}

export function buildOnboardingState(o: {
  dataRoot: string | null;
  trialMode: boolean;
  stat?: StatFn;
  charter: string | null;
  /** `praxia-master.key` présent dans userData (défaut : oui). */
  keyExists?: boolean;
  /** Clé restaurée depuis une phrase, pas encore prouvée sur la base (défaut : non). */
  restoreUnverified?: boolean;
}): OnboardingState {
  const baseExists = isDatabaseInitialized(o.dataRoot, o.stat);
  const charterFinalized = isCharterFinalized(o.charter);
  const restoreRequired = baseExists && (o.keyExists === false || o.restoreUnverified === true);
  return { initialized: baseExists && charterFinalized && !restoreRequired, baseExists, charterFinalized, restoreRequired, trialMode: o.trialMode };
}
