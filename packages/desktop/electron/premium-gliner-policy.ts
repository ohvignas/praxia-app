// Masquage fermé par défaut pour l'envoi Premium : dans l'app empaquetée, GLiNER est
// TOUJOURS exigé. `PRAXIA_PREMIUM_REQUIRE_GLINER=0` (ou toute valeur héritée, par
// exemple via `launchctl setenv`) y est ignoré, et l'ignorance est journalisée sans
// aucune valeur. En développement, le flag garde son comportement historique.

const FLAG = "PRAXIA_PREMIUM_REQUIRE_GLINER";

/** App empaquetée : Electron `app.isPackaged`, ou les marqueurs de production du backend. */
function isProduction(input: { isPackaged: boolean; env: NodeJS.ProcessEnv }): boolean {
  return input.isPackaged || input.env.PRAXIA_STRICT_CORS === "1" || input.env.NODE_ENV === "production";
}

/**
 * `true` en production (GLiNER exigé, rien ne part sans lui) ; `undefined` en dev
 * (le pseudonymiseur lit alors le flag, strict sauf `"0"`).
 */
export function resolvePremiumRequireGliner(input: {
  isPackaged: boolean;
  env: NodeJS.ProcessEnv;
  warn: (message: string) => void;
}): boolean | undefined {
  if (!isProduction(input)) return undefined;
  if (input.env[FLAG] !== undefined) {
    input.warn(`[premium-llm] ${FLAG} est ignoré dans l'app empaquetée : GLiNER reste exigé pour l'envoi Premium.\n`);
  }
  return true;
}
