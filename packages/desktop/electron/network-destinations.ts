// Destinations réseau du processus principal (helpers PURS, aucun import Electron : testables en node).
// App empaquetée : aucune adresse ne vient de l'environnement hérité (`launchctl setenv`, profil du shell). Le service
// juridique, le portail (licence, jetons, comptes), le proxy Premium et le dépôt des packs gardent l'adresse du build :
// constante du code ou fichier embarqué (resources/legal-packs/repository-url.txt). Développement : l'env reste lu.

import { isHttpsOrLocalhost } from "./legal-pack-repository-config";

export const PORTAL_DEFAULT_URL = "https://praxia.illith.com";

/** Variables qui choisiraient une destination réseau ; ignorées en app empaquetée. */
export const INHERITED_DESTINATION_ENV_KEYS: readonly string[] = [
  "PRAXIA_LEGAL_API_URL",
  "PRAXIA_PORTAL_URL",
  "PRAXIA_PREMIUM_LLM_URL",
  "PRAXIA_LEGAL_PACK_REPOSITORY",
];

/** Environnement à lire pour choisir une destination : sans les variables de destination en app empaquetée. */
export function destinationEnv(env: NodeJS.ProcessEnv, isPackaged: boolean): NodeJS.ProcessEnv {
  if (!isPackaged) return env;
  const next: NodeJS.ProcessEnv = { ...env };
  for (const key of INHERITED_DESTINATION_ENV_KEYS) delete next[key];
  return next;
}

/**
 * URL du portail, en refusant tout scheme non-https (hors localhost/127.0.0.1 pour le dev/tests). Un override en
 * http:// enverrait le Bearer token et la clé de licence en clair : on retombe sur le défaut prod.
 */
export function resolvePortalUrl(
  env: NodeJS.ProcessEnv,
  logError: (message: string) => void = (message) => console.error(message),
): string {
  const raw = env.PRAXIA_PORTAL_URL?.trim();
  if (!raw) return PORTAL_DEFAULT_URL;
  if (!isHttpsOrLocalhost(raw)) {
    logError(
      `[portal] PRAXIA_PORTAL_URL rejected — scheme must be https (got "${raw}"). Falling back to ${PORTAL_DEFAULT_URL}.`,
    );
    return PORTAL_DEFAULT_URL;
  }
  return raw;
}

/** Identifiants publics des clients OAuth du courriel (bakés au build, cf. scripts/oauth-bake.mjs). */
export const OAUTH_CLIENT_ID_KEYS: readonly string[] = ["PRAXIA_GOOGLE_CLIENT_ID", "PRAXIA_MS_CLIENT_ID"];

/**
 * Identifiant du client OAuth (il décide du compte auquel partent les jetons). App empaquetée : valeur du build
 * seulement ; absente, le connecteur reste non configuré. Développement : valeur lue au lancement.
 */
export function oauthClientId(input: {
  isPackaged: boolean;
  baked: string | undefined;
  runtime: string | undefined;
}): string | undefined {
  return input.isPackaged ? input.baked : input.runtime;
}

/** Adresse du proxy LLM Premium (le portail, sauf essai local explicite). */
export function resolvePremiumLlmUrl(env: NodeJS.ProcessEnv): string {
  return env.PRAXIA_PREMIUM_LLM_URL ?? env.PRAXIA_PORTAL_URL ?? PORTAL_DEFAULT_URL;
}
