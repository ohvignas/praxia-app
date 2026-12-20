import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Persistance du modèle de chat CHOISI par l'utilisateur (onboarding ou Réglages).
 * Sans elle, le backend retombe sur son défaut codé en dur (« gemma4:e4b ») alors
 * que l'utilisateur a téléchargé un autre modèle → assistant en « model not found ».
 */
const FILE_NAME = "chat-model.json";

export function readSelectedChatModel(dir: string): string | null {
  const path = join(dir, FILE_NAME);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { chatModel?: unknown };
    return typeof parsed.chatModel === "string" && parsed.chatModel.length > 0
      ? parsed.chatModel
      : null;
  } catch {
    return null;
  }
}

export function saveSelectedChatModel(dir: string, chatModel: string): void {
  const path = join(dir, FILE_NAME);
  mkdirSync(dirname(path), { recursive: true });
  // Écriture atomique : pas de fichier à moitié écrit si l'app meurt.
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify({ version: 1, chatModel }, null, 2), "utf8");
  renameSync(tmp, path);
}
