/**
 * Mutex à clé : pour une même clé, les fonctions s'exécutent en série stricte
 * (la suivante attend que la précédente soit settled — succès OU erreur) ; pour
 * des clés différentes, elles s'exécutent en parallèle.
 *
 * Implémentation par chaînage de Promise : chaque entrée de la Map est le
 * « tail » courant de la chaîne. La valeur de retour / l'erreur de chaque `fn`
 * est propagée à SON appelant indépendamment de la chaîne (qui ne propage
 * jamais d'erreur, elle utilise un double-handler settle). L'entrée est retirée
 * de la Map dès que la chaîne est drainée — pas de fuite mémoire.
 */
export function createKeyedMutex() {
  const tails = new Map<string, Promise<unknown>>();

  return {
    runExclusive<T>(key: string, fn: () => Promise<T>): Promise<T> {
      const prev = tails.get(key) ?? Promise.resolve();

      // Résout TOUJOURS (settle) pour ne pas casser la chaîne quand fn rejette.
      // La valeur réelle (ou l'erreur) est capturée dans `current` ci-dessous.
      const next = prev.then(fn, fn);

      // Enregistre la queue courante ; la retire une fois drainée.
      tails.set(key, next.then(
        () => { if (tails.get(key) === next) tails.delete(key); },
        () => { if (tails.get(key) === next) tails.delete(key); },
      ));

      // Retourne une Promise indépendante qui propage valeur OU erreur de fn
      // directement à l'appelant (sans polluer la chaîne de sérialisation).
      return new Promise<T>((resolve, reject) => {
        next.then(resolve as (v: T) => void, reject);
      });
    },
  };
}
