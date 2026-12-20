// Types publics du module praxia-pii-detector.

export type PiiType =
  // Personnes & contacts
  | "person_name"
  | "address"
  | "phone"
  | "email"
  // Identifiants nationaux France
  | "siret"
  | "siren"
  | "nir" // numéro de sécurité sociale FR (INSEE)
  | "rg_number" // numéro de RG / dossier juridiction
  // Identifiants Québec / Canada
  | "neq" // numéro d'entreprise du Québec
  | "ramq" // Régie de l'assurance maladie du Québec
  | "nas" // numéro d'assurance sociale canadien
  // Bancaire & génériques
  | "iban"
  | "credit_card"
  | "organization";

/** `rule` : complément S6b aux noms GLiNER (civilité, liste de noms), chemin strict seulement. */
export type DetectionMethod = "regex" | "gliner" | "rule";

export interface PiiEntity {
  /** Type sémantique du PII. */
  type: PiiType;
  /** Méthode qui a détecté l'entité. */
  method: DetectionMethod;
  /** Offset dans la string d'entrée (0-indexed, inclus). */
  start: number;
  /** Offset de fin (exclusif). */
  end: number;
  /** Sous-chaîne capturée. */
  value: string;
  /** Confiance (0-1). 1 pour les détections regex validées. */
  confidence: number;
}

export interface DetectionResult {
  /** Liste des entités détectées, déduplicquée et triée par `start` croissant. */
  entities: PiiEntity[];
  /** Texte avec PII remplacées par des tokens type `[personne 1]`, `[adresse 2]`, etc. */
  redactedText: string;
  /**
   * `true` seulement si l'inférence GLiNER a réellement tourné sur ce texte
   * (même sans rien trouver). `false` = regex seules (pas de détecteur,
   * GLiNER désactivé, ou GLiNER en échec en mode non strict).
   */
  glinerRan: boolean;
  /**
   * Chemin strict seulement (règles S6b appliquées) : `surnamesLoaded` dit si
   * la liste de noms (`PRAXIA_PII_SURNAMES_PATH`) est chargée. À `false`, seule
   * la règle de civilité tourne : ni liste, ni filtre « déterminant ».
   */
  nameRules?: { surnamesLoaded: boolean };
}

/** Options du détecteur (extensible par pack métier). */
export interface DetectorOptions {
  /** Langue principale du texte. Défaut "fr". */
  language?: "fr" | "en";
  /** Si `true` (défaut), GLiNER tourne après regex pour capter les noms/adresses contextuels. */
  enableGliner?: boolean;
  /** Seuil de confiance minimal pour les détections GLiNER. Défaut 0.55. */
  glinerThreshold?: number;
  /** Sous-ensemble de types à détecter (défaut: tous). */
  types?: PiiType[];
  /**
   * Mode strict : si GLiNER n'est pas enregistré ou échoue, `detect()` rejette
   * avec `GlinerUnavailableError` au lieu de se replier sur les regex seules.
   * Défaut `false` (comportement historique : repli regex).
   */
  requireGliner?: boolean;
  /**
   * Délai max (ms) d'un appel GLiNER, chargement du modèle compris.
   * Défaut : `glinerTimeoutForWindows(n)` = 20 s + 5 s × fenêtres, plafonné
   * à 15 min. Dépassé : refus en mode strict
   * (`reason: "timeout"`), repli regex sinon.
   */
  glinerTimeoutMs?: number;
}
