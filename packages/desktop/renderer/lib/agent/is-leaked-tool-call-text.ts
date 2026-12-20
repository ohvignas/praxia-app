/** Masque le JSON brut d'un appel d'outil fuité par un petit modèle (filet UI). */
export function isLeakedAgentToolCallText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return false;
  return (
    trimmed.includes('"name"') &&
    (trimmed.includes('"parameters"') || trimmed.includes('"arguments"'))
  );
}
