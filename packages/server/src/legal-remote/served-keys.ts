// Clés de documents rendues par le serveur juridique dans ce processus (recherche, résolution, lecture, citations).
//
// Une clé qui n'a pas de forme officielle stricte (`isClientDocumentId` : LEGIARTI, JURITEXT, CNILTEXT…) ne part vers le
// serveur que si le serveur l'a rendue plus tôt : `ja:DTA_<requête>_<date>` porte un numéro de requête, `boi:BOI-…` des
// segments libres. Ainsi rien d'écrit d'après le dossier (nom, numéro d'affaire) ne peut partir dans une URL : seules
// des clés venues du serveur, donc publiques, y retournent. Le processus du poste sert un seul avocat : partager ces clés
// entre conversations et avec l'écran de la bibliothèque ne divulgue rien.

/** Clés gardées au plus (les plus récentes) : l'écran de la bibliothèque et l'assistant les partagent. */
export const SERVED_KEYS_MAX = 5000;

export interface ServedKeys {
  /** Retient des clés rendues par le serveur. Chaque route revérifie la forme du contrat avant tout envoi. */
  remember(ids: Iterable<string>): void;
  has(id: string): boolean;
}

export function createServedKeys(max: number = SERVED_KEYS_MAX): ServedKeys {
  const keys = new Set<string>();
  return {
    remember(ids) {
      for (const id of ids) {
        keys.delete(id);
        keys.add(id);
        if (keys.size > max) keys.delete(keys.values().next().value as string);
      }
    },
    has: (id) => keys.has(id),
  };
}
