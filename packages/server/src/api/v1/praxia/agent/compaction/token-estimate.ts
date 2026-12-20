// Estimation grossière de tokens (chars/4), volontairement conservatrice :
// on arrondit au-dessus pour ne jamais sous-estimer le remplissage du contexte.
// Les compteurs RÉELS d'Ollama (prompt_eval_count) corrigent le tir au tour suivant.

const CHARS_PER_TOKEN = 4;
// Petit forfait par message pour le balisage de rôle/role-tokens du chat template.
const PER_MESSAGE_OVERHEAD = 4;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export function estimateMessageTokens(m: { role: string; content: string }): number {
  return estimateTokens(m.content) + estimateTokens(m.role) + PER_MESSAGE_OVERHEAD;
}

export function estimateMessagesTokens(
  ms: ReadonlyArray<{ role: string; content: string }>,
): number {
  let total = 0;
  for (const m of ms) total += estimateMessageTokens(m);
  return total;
}
