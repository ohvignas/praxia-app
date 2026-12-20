import { ApiError } from "./client";
import { delaiEnClair, estHorsDelai, estPhraseLisible, estServiceMuet, MESSAGE_SERVICE_MUET } from "./user-message";

/**
 * Échec d'une recherche juridique, traduit pour l'avocat. Règle : une panne ne s'affiche JAMAIS comme « Aucun
 * résultat » — il en conclurait que le texte n'existe pas. Chaque message dit que la recherche n'a pas été faite
 * (ou pas envoyée) et pourquoi ; `retryable` dit si le bouton « Réessayer » a un sens.
 */
export interface LegalSearchErrorView {
  message: string;
  retryable: boolean;
  /** Offre gratuite : l'écran propose d'ouvrir la page d'abonnement. */
  subscribe?: true;
}

/** Type d'erreur du service local quand le compte est en offre gratuite (cf. `online.ts`). */
const PLAN_FREE_TYPE = "legal_library_plan_free";

const NON_EFFECTUEE = "Recherche non effectuée : ";

function horsLigne(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/** D'où vient la bibliothèque interrogée : installée sur ce poste (`local`) ou servie en ligne (`online`, défaut). */
export interface LegalSearchErrorOptions {
  source?: "local" | "online";
}

export function describeLegalSearchError(err: unknown, options: LegalSearchErrorOptions = {}): LegalSearchErrorView {
  const local = options.source === "local";
  if (estServiceMuet(err)) {
    // Le `fetch` vise le service local de Praxia (sur le Mac), qui répond même sans internet : c'est lui qui est muet.
    return { message: `${NON_EFFECTUEE}${MESSAGE_SERVICE_MUET.charAt(0).toLowerCase()}${MESSAGE_SERVICE_MUET.slice(1)}`, retryable: true };
  }
  if (estHorsDelai(err)) {
    return {
      message: `${NON_EFFECTUEE}la bibliothèque juridique n'a pas répondu à temps. Réessayez dans un instant.`,
      retryable: true,
    };
  }
  if (err instanceof ApiError) {
    const served = estPhraseLisible(err.serverMessage) ? err.serverMessage.trim() : null;
    // 400 : refusée par Praxia AVANT tout envoi (nom propre, numéro RG, filtre non disponible) — ce n'est pas une panne.
    if (err.status === 400) {
      return {
        message: served ?? `${NON_EFFECTUEE}la demande n'a pas été acceptée. Reformulez-la.`,
        retryable: false,
      };
    }
    if (err.status === 401) {
      return {
        message: `${NON_EFFECTUEE}la session de Praxia a expiré sur ce poste. Fermez puis rouvrez l'application.`,
        retryable: false,
      };
    }
    if (err.status === 403 && err.serverType === PLAN_FREE_TYPE && served !== null) {
      return { message: served, retryable: false, subscribe: true };
    }
    if (err.status === 403) {
      return {
        message:
          served ??
          `${NON_EFFECTUEE}l'accès à la bibliothèque juridique en ligne a été refusé. Vérifiez la licence de ce poste dans votre compte Praxia.`,
        retryable: false,
      };
    }
    // Bibliothèque de la juridiction ni installée ni servie en ligne : réessayer n'y changerait rien.
    if (err.status === 404) {
      return {
        message:
          served ??
          `${NON_EFFECTUEE}la bibliothèque juridique de cette juridiction n'est pas disponible sur ce poste. Vérifiez-la dans Réglages › Bibliothèque légale.`,
        retryable: false,
      };
    }
    if (err.status === 429) {
      const attente = err.retryAfterSeconds !== undefined ? delaiEnClair(err.retryAfterSeconds) : "un instant";
      return { message: `${NON_EFFECTUEE}trop de recherches en peu de temps. Réessayez dans ${attente}.`, retryable: true };
    }
    // Bibliothèque installée : la recherche ne passe pas par internet, inutile d'en parler.
    if (err.status >= 500 && local) {
      return {
        message: `${NON_EFFECTUEE}la bibliothèque juridique installée sur ce poste n'a pas pu être lue. Réessayez dans un instant.`,
        retryable: true,
      };
    }
    if (err.status >= 500 && horsLigne()) {
      return {
        message: `${NON_EFFECTUEE}ce poste n'est pas connecté à internet. Rétablissez la connexion, puis réessayez.`,
        retryable: true,
      };
    }
    if (err.status >= 500) {
      return {
        message:
          served ?? `${NON_EFFECTUEE}la bibliothèque juridique est momentanément indisponible. Réessayez dans quelques instants.`,
        retryable: true,
      };
    }
  }
  return { message: `${NON_EFFECTUEE}une erreur inattendue s'est produite. Réessayez.`, retryable: true };
}
