import { existsSync, readFileSync, statSync } from "node:fs";

// Repli aligné sur le catalogue (machine < 24 Go).
export const DEFAULT_CHAT_MODEL = "gemma4:e2b";

/** Résolveur UNIQUE du modèle de chat : fichier live, PRAXIA_AGENT_MODEL, OLLAMA_CHAT_MODEL, défaut. */
export function resolveChatModelId(env: NodeJS.ProcessEnv): string {
  return resolveAgentModelId({
    fileModel: readSelectedChatModelFile(env.PRAXIA_CHAT_MODEL_FILE),
    envModel: env.PRAXIA_AGENT_MODEL?.trim() || env.OLLAMA_CHAT_MODEL,
    fallback: DEFAULT_CHAT_MODEL,
  });
}

export function resolveAgentModelId(input: {
  fileModel: string | null;
  envModel: string | undefined;
  fallback: string;
}): string {
  const file = input.fileModel?.trim();
  if (file) return file;
  const env = input.envModel?.trim();
  if (env) return env;
  return input.fallback;
}

// Lecture LIVE du modèle choisi par l'utilisateur (chat-model.json écrit par le
// desktop). Cache invalidé par mtime, keyé PAR CHEMIN : un cache keyé par le seul
// mtime servirait le modèle d'un fichier pour un autre au même mtime (collision
// sur FS rapide → tests flaky + résultat faux si deux chemins partagent un mtime).
const cache = new Map<string, { mtimeMs: number; model: string | null }>();
export function readSelectedChatModelFile(path: string | undefined): string | null {
  if (!path || !existsSync(path)) return null;
  try {
    const mtimeMs = statSync(path).mtimeMs;
    const cached = cache.get(path);
    if (cached && cached.mtimeMs === mtimeMs) return cached.model;
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { chatModel?: unknown };
    const model =
      typeof parsed.chatModel === "string" && parsed.chatModel.length > 0 ? parsed.chatModel : null;
    cache.set(path, { mtimeMs, model });
    return model;
  } catch {
    return null;
  }
}
