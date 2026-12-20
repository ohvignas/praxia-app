// Clés d'API FICTIVES du mode aperçu, au format réel de chaque fournisseur (OpenRouter : `sk-or-v1-` + 64 hex ;
// Mistral : 32 caractères alphanumériques ; OpenAI : préfixe `sk-proj-` ; Scaleway : clé secrète à la forme d'un UUID ;
// OVHcloud : jeton à points de forme JWT, jusqu'à 4096 caractères ; Infomaniak : format non documenté, longueur seule).
// Chacune passe `providerKeyProblem` (source unique, @praxia/model-selector).
// Rien n'est envoyé : le pont simulé les garde en mémoire.
import type { OnlineProviderId } from "@praxia/model-selector/public";

// `CLES_ESSAI` : acceptées. `CLES_REFUSEES` : refusées « par le fournisseur », pour voir le cas d'erreur.

export const CLES_ESSAI = {
  openrouter: `sk-or-v1-${"0123456789abcdef".repeat(4)}`,
  mistral: "ApercuEssaiMistral00000000000000",
  scaleway: "0a9e5c1b-7d3f-4e62-9b18-c4a7f0e2d351",
  ovhcloud: `eyJhbGciOiJFZERTQSIsImtpZCI6ImFwZXJjdSJ9.${"QXBlcmN1RXNzYWk".repeat(6)}.${"c2lnbmF0dXJl".repeat(7)}`,
  openai: `sk-proj-ApercuEssai${"0123456789".repeat(4)}`,
  infomaniak: "ApercuEssaiInfomaniak0000000000000000",
} as const satisfies Record<OnlineProviderId, string>;

export const CLES_REFUSEES = {
  openrouter: `sk-or-v1-${"deadbeef".repeat(8)}`,
  mistral: "ApercuRefuseeMistral000000000000",
  scaleway: "deadbeef-0000-4000-8000-00000000dead",
  ovhcloud: `eyJhbGciOiJFZERTQSIsImtpZCI6InJlZnVzZWUifQ.${"UmVmdXNlZQ".repeat(8)}.${"c2lnbmF0dXJl".repeat(7)}`,
  openai: `sk-proj-ApercuRefusee${"9876543210".repeat(4)}`,
  infomaniak: "ApercuRefuseeInfomaniak00000000000000",
} as const satisfies Record<OnlineProviderId, string>;

/** Exposé au panneau « En ligne » (bandeau de simulation) ; absent hors aperçu. */
export interface ApercuCles {
  essai: Record<OnlineProviderId, string>;
  refusee: Record<OnlineProviderId, string>;
}

export const APERCU_CLES: ApercuCles = { essai: { ...CLES_ESSAI }, refusee: { ...CLES_REFUSEES } };
