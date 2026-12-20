// Proxy Premium du desktop : l'URL « locale » du backend (OLLAMA_BASE_URL) est alors un proxy de boucle
// locale qui envoie le chat (`POST /api/chat`), masqué, au portail Praxia quand l'utilisateur a consenti.
// Le desktop pose PRAXIA_PREMIUM_LLM_SETTINGS_FILE (son fichier de consentement) seulement quand ce proxy
// tourne. On le relit à chaque appel, comme le proxy : la destination écrite à l'audit suit le vrai envoi.
import { readFileSync } from "node:fs";

/** `true` quand le prochain chat « local » partira en réalité au portail Premium. */
export function premiumChatConsented(env: NodeJS.ProcessEnv): boolean {
  const file = env.PRAXIA_PREMIUM_LLM_SETTINGS_FILE?.trim();
  if (!file) return false;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { version?: unknown; cloudLlmConsent?: unknown };
    // Mêmes règles que le proxy (premium-llm-settings.ts) : autre version ou illisible ⇒ pas de consentement.
    return parsed.version === 1 && parsed.cloudLlmConsent === true;
  } catch {
    return false;
  }
}
