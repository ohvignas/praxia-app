// Amorçage du MODE APERÇU (renderer servi par Vite, ouvert dans un navigateur ordinaire).
//
// Ce module n'est chargé que par la ligne d'amorçage de `renderer/main.tsx`, elle-même sous `import.meta.env.DEV` :
// en build de production, la branche est morte, ce module et le simulateur ne sont pas dans le bundle (vérifié par
// `tests/apercu-bundle.test.ts`). Le simulateur n'est importé (import dynamique) que si les TROIS conditions tiennent :
//   (a) développement Vite (`import.meta.env.DEV`) ;
//   (b) vrai pont absent (`window.praxia` indéfini : jamais dans Electron, où le preload l'expose) ;
//   (c) indicateur explicite : `VITE_PRAXIA_APERCU=1` au lancement de Vite, ou `?apercu=1` dans l'URL.

export interface ConditionsApercu {
  /** `import.meta.env.DEV` */
  dev: boolean;
  /** `window.praxia !== undefined` */
  pontPresent: boolean;
  /** `import.meta.env.VITE_PRAXIA_APERCU` */
  drapeauEnv: string | undefined;
  /** `window.location.search` */
  recherche: string;
}

/** Les trois conditions, pures (testées sans navigateur). */
export function apercuDemande(c: ConditionsApercu): boolean {
  if (c.dev !== true) return false;
  if (c.pontPresent) return false;
  if (c.drapeauEnv === "1") return true;
  return new URLSearchParams(c.recherche).get("apercu") === "1";
}

/** Installe le simulateur si les trois conditions tiennent ; ne fait rien sinon. Ne lève jamais. */
export async function amorcerApercu(): Promise<boolean> {
  const demande = apercuDemande({
    dev: import.meta.env.DEV,
    pontPresent: typeof window !== "undefined" && window.praxia !== undefined,
    drapeauEnv: import.meta.env.VITE_PRAXIA_APERCU as string | undefined,
    recherche: typeof window !== "undefined" ? window.location.search : "",
  });
  if (!demande) return false;
  try {
    const { demarrerApercu } = await import("./simulateur");
    demarrerApercu();
    return true;
  } catch (err) {
    console.error("[aperçu] le simulateur n'a pas pu démarrer", err);
    return false;
  }
}
