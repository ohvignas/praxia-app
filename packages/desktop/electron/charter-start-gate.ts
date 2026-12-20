// Garde du processus principal sur le démarrage des services locaux (coffre, backend, moteur : donc l'accès aux
// dossiers). Tant que la charte d'usage n'est pas finalisée, seul l'accueil peut les démarrer : il en a besoin à
// l'étape bibliothèque (création du coffre, phrase de récupération), AVANT la charte. Le démarrage automatique et le
// déverrouillage, eux, sont refusés avec le code `charter_required`.
//
// Le drapeau « l'accueil a demandé les services » vit dans la mémoire de CE processus seulement : jamais écrit sur
// disque, posé par un seul appelant (le gestionnaire du canal `praxia:start-local-services`, que seul l'accueil
// utilise), remis à zéro quand l'accueil se termine (finalisation de la charte).
//
// LIMITE CONNUE : la garde protège le chemin normal (relance, état perdu, bogue de l'interface). Elle ne protège pas
// contre un renderer compromis, qui peut appeler le canal de l'accueil lui-même ; c'est inhérent, puisque l'accueil
// légitime doit pouvoir démarrer les services avant la charte.
//
// Sans dépendance à Electron : la lecture de la charte est injectée (testable hors Electron).

export const CHARTER_REQUIRED = "charter_required";

export class CharterRequiredError extends Error {
  readonly code = CHARTER_REQUIRED;
  constructor() {
    super("La charte d'usage n'est pas signée : les services locaux ne démarrent pas.");
    this.name = "CharterRequiredError";
  }
}

export interface CharterStartGate {
  /** L'accueil demande les services (canal `praxia:start-local-services`) : permis jusqu'à la fin de l'accueil. */
  allowForOnboarding(): void;
  /** L'accueil est terminé (charte finalisée) : le drapeau retombe. */
  onboardingFinished(): void;
  /** Démarrage permis ? Charte finalisée, ou accueil en cours dans cette session. Lecture en échec : non. */
  startAllowed(): Promise<boolean>;
  /** Lève `CharterRequiredError` si le démarrage n'est pas permis. */
  assertStartAllowed(): Promise<void>;
}

export function createCharterStartGate(deps: { isFinalized(): Promise<boolean> }): CharterStartGate {
  let askedByOnboarding = false;
  const startAllowed = async (): Promise<boolean> => {
    if (askedByOnboarding) return true;
    try {
      return (await deps.isFinalized()) === true;
    } catch {
      return false;
    }
  };
  return {
    allowForOnboarding: () => {
      askedByOnboarding = true;
    },
    onboardingFinished: () => {
      askedByOnboarding = false;
    },
    startAllowed,
    assertStartAllowed: async () => {
      if (!(await startAllowed())) throw new CharterRequiredError();
    },
  };
}

/** Refus de la garde transmis à l'interface comme un code (l'écran de verrouillage ramène alors à l'accueil). */
export type CharterGatedResult<T> = T | { ready: false; reason: typeof CHARTER_REQUIRED };

export async function unlessCharterRequired<T>(run: () => Promise<T>): Promise<CharterGatedResult<T>> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof CharterRequiredError) return { ready: false, reason: CHARTER_REQUIRED };
    throw err;
  }
}
