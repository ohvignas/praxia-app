/**
 * Où l'assistant cherche le droit. Décision du 19/11/2026 : « serveur seul » pour la France.
 *
 *  - France, recherche en ligne en service : le serveur juridique, et lui seul. Si elle n'est pas disponible sur ce
 *    poste (aucune licence), l'assistant n'a PAS d'outil de recherche et le dit à l'avocat. Jamais de repli sur un
 *    pack local, même installé : il peut être périmé, et l'avocat ne saurait pas d'où vient la réponse.
 *  - France, recherche en ligne désactivée par l'exploitant (`PRAXIA_LEGAL_API_DISABLED=1`, ou adresse refusée) :
 *    ancien comportement, pack local s'il est installé. C'est l'interrupteur de retour arrière, explicite.
 *  - Autres juridictions : le serveur ne les sert pas ; pack local s'il est installé, comme avant.
 */
import type { RemoteLegalSearchService } from "../../../../legal-remote/remote-search";

export type LegalSearchChoice<J extends string = string> =
  | { kind: "remote"; service: RemoteLegalSearchService }
  | { kind: "local"; jurisdictionId: J }
  /**
   * Aucun outil de recherche juridique. `online_unavailable` : la recherche en ligne existe mais pas pour ce poste ;
   * `no_jurisdiction` : aucun droit applicable connu (ni dossier, ni requête, ni défaut du cabinet) ;
   * `no_library` : rien n'est installé pour cette juridiction.
   */
  | { kind: "none"; reason: "online_unavailable" | "no_jurisdiction" | "no_library" };

/**
 * Droit applicable inconnu : on ne suppose JAMAIS la France (ni un autre pays). Appliquer par défaut le droit d'une
 * mauvaise juridiction serait pire que de ne pas répondre. L'assistant le dit et indique où le régler.
 */
export function jurisdictionUndefinedPrompt(hasCase: boolean): string {
  return (
    "\n\nLe droit applicable n'est pas défini : tu ne sais pas de quel pays relève la question, et tu n'as aucun outil " +
    "de la bibliothèque juridique. Ne suppose aucune juridiction et ne cite aucun article, aucune décision ni aucun " +
    "chiffre comme s'il venait de la bibliothèque juridique. Si l'avocat pose une question de droit, dis-lui clairement " +
    "que la recherche dans la bibliothèque juridique n'est pas active parce que le droit applicable n'est pas choisi" +
    (hasCase
      ? ", et qu'il peut le choisir dans cette affaire : « Modifier l'affaire », champ « Droit applicable »."
      : ", et qu'elle s'active dans une affaire dont le droit applicable est choisi (« Modifier l'affaire », champ « Droit applicable »).")
  );
}

/** Consigne ajoutée au prompt système quand l'assistant n'a pas d'outil de bibliothèque juridique. */
export function noLegalToolPrompt(
  reason: "online_unavailable" | "no_jurisdiction" | "no_library",
  o: { hasCase: boolean; notInstalledPrompt: string },
): string {
  if (reason === "online_unavailable") return ONLINE_LIBRARY_UNAVAILABLE_PROMPT;
  if (reason === "no_jurisdiction") return jurisdictionUndefinedPrompt(o.hasCase);
  return o.notInstalledPrompt;
}

export const ONLINE_LIBRARY_UNAVAILABLE_PROMPT =
  "\n\nLa recherche dans le droit se fait sur la bibliothèque juridique Praxia en ligne, et elle n'est pas disponible " +
  "sur ce poste (aucune licence Praxia active). Tu n'as donc aucun outil de la bibliothèque juridique : ne cite aucun " +
  "article, aucune décision, aucun chiffre de mémoire comme s'il venait de la bibliothèque juridique. Si l'avocat pose une question de " +
  "droit, dis-lui clairement que la recherche juridique en ligne n'est pas active sur ce poste et qu'elle demande " +
  "une licence Praxia active, puis réponds sans source vérifiée en le signalant.";

/**
 * Le pack local peut-il être consulté pour cette juridiction ? Non pour la France quand la recherche en ligne est en
 * service. Règle unique, partagée par l'outil de recherche et par la recherche approfondie.
 */
export function localPackAllowed(jurisdiction: string | undefined, remote: unknown): boolean {
  return !(jurisdiction === "FR" && Boolean(remote));
}

export async function chooseLegalSearch<J extends string>(input: {
  jurisdiction: J | undefined;
  /** Un moteur local est branché ET un pack est installé pour cette juridiction. */
  localAvailable: boolean;
  /** `null` : recherche en ligne désactivée par l'exploitant. */
  remote: RemoteLegalSearchService | null | undefined;
}): Promise<LegalSearchChoice<J>> {
  const { jurisdiction, remote } = input;
  if (jurisdiction === "FR" && remote) {
    const available = await remote.available().catch(() => false);
    return available ? { kind: "remote", service: remote } : { kind: "none", reason: "online_unavailable" };
  }
  if (jurisdiction !== undefined && input.localAvailable && localPackAllowed(jurisdiction, remote)) {
    return { kind: "local", jurisdictionId: jurisdiction };
  }
  return { kind: "none", reason: jurisdiction === undefined ? "no_jurisdiction" : "no_library" };
}
