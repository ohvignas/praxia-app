import type { LegalApiHealthResult } from "../../praxia-bridge.d";
import type { LibraryPlan } from "./steps/PackStep";

/** Bouton principal du pied à l'étape Bibliothèque. */
export type PackFooterAction = "continue-without" | "retry" | "next";

/**
 * « Continuer sans bibliothèque » est réservé au compte gratuit : ce n'est pas un « Passer », il ne dépend ni du mode
 * développement ni de l'aperçu, et un compte payant ne le voit jamais. Compte payant dont la bibliothèque ne répond
 * pas (hors ligne, erreur du service) : « Réessayer » seulement. Service désactivé par réglage (`disabled`) : réessayer
 * n'y changerait rien, l'accueil continue.
 */
export function packFooterAction(plan: LibraryPlan, health: LegalApiHealthResult | null): PackFooterAction {
  if (plan === "gratuit") return "continue-without";
  if (health?.kind === "offline" || (health?.kind === "error" && health.reason !== "disabled")) return "retry";
  return "next";
}
