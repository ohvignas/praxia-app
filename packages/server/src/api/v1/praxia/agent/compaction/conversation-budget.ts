// Budget de tokens pour la portion CONVERSATION du prompt, dérivé du num_ctx
// effectif. On réserve des marges pour la réponse du modèle, le système (persona
// + outils) et les sources juridiques RAG. Seuil de compaction = 78% du budget.

export const RESPONSE_MARGIN = 1500;
export const SYSTEM_MARGIN = 1500; // plancher de sécurité si systemTokens mal estimé
export const SOURCES_MARGIN = 2500; // plancher de sécurité pour les sources RAG
export const RECALL_MARGIN = 800; // budget max du bloc <rappel>
const MIN_CONVERSATION_BUDGET = 1024;
export const THRESHOLD_RATIO = 0.78;
const DEFAULT_NUM_CTX = 8192;

export function effectiveNumCtx(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.OLLAMA_NUM_CTX;
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_NUM_CTX;
}

/**
 * Place gardée pour la réponse (réflexion comprise) : 1/32 de la fenêtre, jamais moins que `min`.
 * Jusqu'à 48k, le minimum l'emporte : les fenêtres locales gardent leur marge.
 */
export function responseReserveTokens(numCtx: number, min: number = RESPONSE_MARGIN): number {
  return Math.max(min, Math.floor(numCtx / 32));
}

/**
 * Au-delà de cette fenêtre, l'estimation à 4 caractères par jeton (le français en compte environ 3,3) laisserait
 * la conversation dépasser la vraie fenêtre de dizaines de milliers de jetons : elle est comptée à 3. Le budget ne
 * descend jamais sous celui de ce seuil : un contexte plus grand ne donne jamais moins.
 */
const PRECISE_ESTIMATE_ABOVE = 65_536;
const LARGE_WINDOW_ESTIMATE_RATIO = 3 / 4;

export function computeBudget(opts: {
  numCtx: number;
  systemTokens: number;
  sourcesTokens: number;
  summaryTokens: number;
}): { conversationBudget: number; threshold: number; hardCap: number } {
  // On prend le MAX entre l'estimation réelle et le plancher de marge, pour ne
  // jamais sous-réserver si l'estimation se trompe.
  const sys = Math.max(opts.systemTokens, SYSTEM_MARGIN);
  const src = Math.max(opts.sourcesTokens, SOURCES_MARGIN);
  const response = responseReserveTokens(opts.numCtx);
  const freeIn = (window: number): number => window - (responseReserveTokens(window) + sys + src + opts.summaryTokens);
  const conversationBudget = Math.max(
    MIN_CONVERSATION_BUDGET,
    freeIn(Math.min(opts.numCtx, PRECISE_ESTIMATE_ABOVE)),
    opts.numCtx > PRECISE_ESTIMATE_ABOVE ? Math.floor(freeIn(opts.numCtx) * LARGE_WINDOW_ESTIMATE_RATIO) : 0,
  );
  const threshold = Math.floor(THRESHOLD_RATIO * conversationBudget);
  const hardCap = opts.numCtx - response;
  return { conversationBudget, threshold, hardCap };
}

export function isOverThreshold(contextTokens: number, threshold: number): boolean {
  return contextTokens >= threshold;
}
