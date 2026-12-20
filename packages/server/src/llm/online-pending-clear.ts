// Effacement de clé de fournisseur en ligne non confirmé : le principal écrit l'intention (identifiants seulement,
// jamais la clé) dans un fichier de userData dont le chemin arrive par PRAXIA_ONLINE_PENDING_CLEAR_FILE. Tant qu'un
// fournisseur y figure, aucun envoi en ligne ne part vers lui, quel que soit l'état du coffre (fail-closed).
// Variable non posée (dev, tests) : aucun blocage. Fichier absent : aucun effacement en attente. Illisible : tout interdit.
import { readFileSync } from "node:fs";
import type { OnlineProviderId } from "@praxia/model-selector";

export function isOnlineProviderPendingClear(providerId: OnlineProviderId, env: NodeJS.ProcessEnv): boolean {
  const file = env.PRAXIA_ONLINE_PENDING_CLEAR_FILE?.trim();
  if (!file) return false;
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ENOENT";
  }
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; pendingClear?: unknown };
    if (parsed.version !== 1 || !Array.isArray(parsed.pendingClear)) return true;
    return parsed.pendingClear.includes(providerId);
  } catch {
    return true;
  }
}
