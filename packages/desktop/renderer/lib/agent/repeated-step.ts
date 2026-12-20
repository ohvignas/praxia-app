/**
 * Deux étapes d'outil consécutives identiques (même outil, même résultat) s'affichent deux fois de suite
 * (« 2 passage(s) trouvé(s) » + mêmes pièces). On n'affiche que la première.
 */
interface StepPart {
  type: string;
  toolCallId?: string;
  toolName?: string;
  result?: unknown;
}

export function isRepeatedStep(content: readonly StepPart[], toolCallId: string): boolean {
  const index = content.findIndex((p) => p.type === "tool-call" && p.toolCallId === toolCallId);
  if (index < 1) return false;
  const current = content[index]!;
  if (current.result === undefined) return false;
  // Les fragments de réflexion sont invisibles : ils n'interrompent pas la répétition.
  let prevIndex = index - 1;
  while (prevIndex >= 0 && content[prevIndex]!.type === "reasoning") prevIndex--;
  const prev = prevIndex >= 0 ? content[prevIndex]! : null;
  if (!prev || prev.type !== "tool-call" || prev.toolName !== current.toolName || prev.result === undefined) return false;
  return JSON.stringify(prev.result) === JSON.stringify(current.result);
}
