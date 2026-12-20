/**
 * « Passer » et « Plus tard » de l'accueil : raccourcis de développement, jamais en production.
 * Règle unique, appliquée par la vraie app (`dev` = `import.meta.env.DEV`, faux dans le bundle) comme par l'aperçu
 * navigateur rendu « comme en production » (`&prod=1`, marqueur `data-apercu-prod`).
 * Les boutons eux-mêmes sont en plus retirés du bundle de production (voir `DevShortcutButton` dans OnboardingWizard),
 * ce que vérifie scripts/check-onboarding-prod-bundle.mjs.
 */
export function onboardingShortcutsShown({ dev, apercuProd }: { dev: boolean; apercuProd: boolean }): boolean {
  return dev && !apercuProd;
}
