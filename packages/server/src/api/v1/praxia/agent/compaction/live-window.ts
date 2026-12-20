import type { ModelMessage } from "ai";

// Renvoie les `liveCount` derniers ModelMessage d'origine (jamais aplatis en texte :
// un résultat d'outil doit rester un tableau de parts, sinon le schéma ModelMessage[]
// est rejeté). Si la coupe tombe sur un message `tool`, on recule jusqu'à l'`assistant`
// qui porte l'appel, pour ne jamais envoyer un résultat sans son appel.
export function selectLiveModelMessages(modelMessages: ModelMessage[], liveCount: number): ModelMessage[] {
  let start = Math.max(0, modelMessages.length - liveCount);
  while (start > 0 && modelMessages[start]?.role === "tool") start--;
  return modelMessages.slice(start);
}
