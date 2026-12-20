// Clé de fournisseur en ligne qui n'a pas pu être effacée ou enregistrée (lot d1). Toujours l'état réel : un effacement
// non confirmé dit « clé encore présente », jamais « pas de clé ».
import type { OnlineProviderFailureView } from "../praxia-bridge.d";
import { providerSheet } from "@praxia/model-selector/public";

/** « de Mistral AI », « d'OpenAI », « d'OVHcloud ». */
function deNom(name: string): string {
  return /^[aeiouyéèêàâîôûAEIOUYÉÈÊÀÂÎÔÛ]/.test(name) ? `d'${name}` : `de ${name}`;
}

export function keyFailureText(f: OnlineProviderFailureView): string {
  const de = deNom(providerSheet(f.providerId).displayName);
  if (f.kind === "clear") return `La clé ${de} n'a pas pu être effacée — clé encore présente.`;
  return f.keyPresent === true
    ? `La clé ${de} n'a pas pu être enregistrée — elle n'est pas encore au coffre.`
    : `La clé ${de} n'a pas pu être enregistrée.`;
}
