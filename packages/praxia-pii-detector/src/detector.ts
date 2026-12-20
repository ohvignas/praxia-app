// Facade qui combine regex (rapide, déterministe) + GLiNER (sémantique, fallback).
import { GlinerDecodeError, countGlinerWindows } from "./gliner-span.js";
import { applyNameRules, loadSurnames, personsAmongOrganizations } from "./name-rules.js";
import { detectRegex } from "./regex-detector.js";
import { redact } from "./redact.js";
import type { DetectionResult, DetectorOptions, PiiEntity } from "./types.js";

export interface GlinerDetectOptions {
  /** Une organisation ne fait jamais écarter une personne ou une adresse qu'elle chevauche. */
  organizationsYield?: boolean;
}

/**
 * Détecteur GLiNER (interface). L'implémentation concrète vit dans
 * `./gliner-detector.ts` et est chargée à la demande pour éviter
 * d'embarquer onnxruntime quand on ne fait que de la regex.
 */
export interface GlinerDetector {
  detect(text: string, threshold: number, options?: GlinerDetectOptions): Promise<PiiEntity[]>;
  /** `true` quand le modèle est chargé. Absent ⇒ considéré prêt dès l'enregistrement. */
  isReady?(): boolean;
}

/** Raison pour laquelle GLiNER n'a pas pu tourner en mode strict. */
export type GlinerUnavailableReason =
  | "not_registered"
  | "disabled"
  | "failed"
  | "timeout"
  | "decode_error";

/**
 * Délai max d'un appel GLiNER, proportionnel au nombre de fenêtres :
 * 20 s + 5 s par fenêtre, plafonné à 15 min. Débit mesuré avec le vrai modèle :
 * ~2 s par fenêtre (47 589 car. = 21 fenêtres en 41 s, modèle chargé), soit
 * environ 2,5× de marge.
 * Le délai borne TOUT l'appel. Tant que le modèle n'est pas chargé
 * (`isReady() === false`), `GLINER_LOAD_MARGIN_MS` s'y ajoute pour le
 * chargement (mesuré de 10 à 29 s).
 * Au-delà : refus en mode strict, repli regex sinon.
 */
export const GLINER_TIMEOUT_BASE_MS = 20_000;
export const GLINER_TIMEOUT_PER_WINDOW_MS = 5_000;
export const GLINER_TIMEOUT_MAX_MS = 15 * 60_000;
export const GLINER_LOAD_MARGIN_MS = 60_000;

/** Délai GLiNER pour `windows` fenêtres (voir `GLINER_TIMEOUT_*`). */
export function glinerTimeoutForWindows(windows: number): number {
  return Math.min(
    GLINER_TIMEOUT_BASE_MS + GLINER_TIMEOUT_PER_WINDOW_MS * windows,
    GLINER_TIMEOUT_MAX_MS,
  );
}

class GlinerTimeoutError extends Error {
  constructor() {
    super("[pii-detector] GLiNER timeout");
    this.name = "GlinerTimeoutError";
  }
}

/** Course entre l'appel GLiNER et un timeout ; un rejet tardif est absorbé. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  p.catch(() => undefined); // l'inférence ONNX n'est pas annulable : on ignore son issue tardive
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new GlinerTimeoutError()), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Levée par `detect(..., { requireGliner: true })` quand GLiNER ne peut pas
 * tourner. Le message ne contient JAMAIS le texte analysé.
 */
export class GlinerUnavailableError extends Error {
  readonly reason: GlinerUnavailableReason;
  constructor(reason: GlinerUnavailableReason) {
    // Volontairement sans `cause` : l'erreur sous-jacente pourrait recopier le texte.
    super(`[pii-detector] GLiNER indisponible (${reason}) : détection stricte refusée`);
    this.name = "GlinerUnavailableError";
    this.reason = reason;
  }
}

let glinerSingleton: GlinerDetector | null = null;

/** Injecter une instance GLiNER (testable, lazy). */
export function setGlinerDetector(detector: GlinerDetector | null): void {
  glinerSingleton = detector;
}

/** `true` si un détecteur GLiNER est enregistré ET prêt (modèle chargé). */
export function glinerReady(): boolean {
  if (!glinerSingleton) return false;
  return glinerSingleton.isReady ? glinerSingleton.isReady() : true;
}

/** Nom de l'erreur seulement : jamais son message (il pourrait recopier le texte). */
function errorKind(err: unknown): string {
  return err instanceof Error ? err.name : typeof err;
}

function strictFailure(reason: GlinerUnavailableReason, cause?: unknown): GlinerUnavailableError {
  // Log obligatoire, SANS contenu de texte ni message d'erreur sous-jacent.
  console.warn(
    `[pii-detector] gliner_unavailable reason=${reason}` +
      (cause === undefined ? "" : ` error=${errorKind(cause)}`),
  );
  return new GlinerUnavailableError(reason);
}

/**
 * Détecte les PII dans `text` et retourne :
 *   - la liste des entités triées
 *   - le texte rédacté avec tokens `[personne 1]`, `[email 2]`, etc.
 *   - `glinerRan` : GLiNER a-t-il réellement tourné ?
 *
 * Priorité : regex (haute confiance, plage exacte) > GLiNER (sémantique).
 * Les entités GLiNER chevauchant une entité regex sont supprimées.
 *
 * `requireGliner: true` : GLiNER absent, désactivé ou en échec ⇒ rejet
 * `GlinerUnavailableError`, jamais de repli silencieux sur les regex.
 */
export async function detect(
  text: string,
  options: DetectorOptions = {},
): Promise<DetectionResult> {
  const strict = options.requireGliner === true;
  if (strict && options.enableGliner === false) throw strictFailure("disabled");
  if (strict && !glinerSingleton) throw strictFailure("not_registered");

  const regexEntities = detectRegex(text, options.types ? { types: options.types } : {});

  let glinerEntities: PiiEntity[] = [];
  let glinerRan = false;
  let nameRules: DetectionResult["nameRules"];
  if (options.enableGliner !== false && glinerSingleton) {
    try {
      const threshold = options.glinerThreshold ?? 0.55;
      const organizationsYield = options.types?.includes("organization") === false;
      const loadMargin = glinerReady() ? 0 : GLINER_LOAD_MARGIN_MS;
      const timeoutMs =
        options.glinerTimeoutMs ?? glinerTimeoutForWindows(countGlinerWindows(text)) + loadMargin;
      glinerEntities = await withTimeout(glinerSingleton.detect(text, threshold, { organizationsYield }), timeoutMs);
      glinerRan = true;
      if (organizationsYield) {
        glinerEntities = [...glinerEntities, ...personsAmongOrganizations(text, glinerEntities)];
      }
      if (options.types) {
        const allow = new Set(options.types);
        glinerEntities = glinerEntities.filter((e) => allow.has(e.type));
      }
      // S6b (banc E3) : compléments aux noms, seulement sur le chemin strict.
      if (strict && (!options.types || options.types.includes("person_name"))) {
        const surnames = loadSurnames();
        glinerEntities = applyNameRules(text, glinerEntities, regexEntities, surnames);
        nameRules = { surnamesLoaded: surnames !== null };
      }
    } catch (err) {
      if (strict) {
        const reason: GlinerUnavailableReason =
          err instanceof GlinerTimeoutError
            ? "timeout"
            : err instanceof GlinerDecodeError
              ? "decode_error"
              : "failed";
        throw strictFailure(reason, err);
      }
      // Fail-open : si GLiNER plante, on garde les regex et on log le seul NOM
      // de l'erreur (son message pourrait recopier le texte analysé).
      console.error(
        `[pii-detector] GLiNER detection failed, falling back to regex: error=${errorKind(err)}`,
      );
    }
  }

  const merged = mergeEntities(text, regexEntities, glinerEntities);
  const { redactedText } = redact(text, offsetSafe(text, merged));
  return { entities: merged, redactedText, glinerRan, ...(nameRules ? { nameRules } : {}) };
}

/**
 * Merge regex + GLiNER. Si une entité GLiNER chevauche une entité regex,
 * la regex (priorité haute, confiance 1.0) gagne et l'entité GLiNER est rejetée.
 * Exception : une entité dont la valeur n'est pas le texte à ses offsets (incohérente)
 * est gardée. Ses offsets ne disent pas où elle est ; seule sa valeur compte, et la
 * rejeter laisserait partir le nom en clair.
 */
function mergeEntities(text: string, regex: PiiEntity[], gliner: PiiEntity[]): PiiEntity[] {
  const result: PiiEntity[] = [...regex];
  for (const g of gliner) {
    const incoherent = text.slice(g.start, g.end) !== g.value;
    const overlap = regex.some((r) => g.start < r.end && r.start < g.end);
    if (incoherent || !overlap) result.push(g);
  }
  return result.sort((a, b) => a.start - b.start);
}

/**
 * Entités utilisables par une rédaction par offsets : une entité incohérente qui chevauche
 * une regex en est retirée (comme avant qu'elle soit gardée par `mergeEntities`), sinon
 * `redact` sauterait la regex et laisserait une partie du numéro en clair. Elle reste dans
 * `entities` : le mode strict la masque par sa valeur.
 */
export function offsetSafe(text: string, entities: PiiEntity[]): PiiEntity[] {
  const regex = entities.filter((e) => e.method === "regex");
  return entities.filter(
    (e) =>
      e.method === "regex" ||
      text.slice(e.start, e.end) === e.value ||
      !regex.some((r) => e.start < r.end && r.start < e.end),
  );
}

/** Détection synchrone (regex uniquement) — utile pour les hot paths. */
export function detectSync(text: string, options: DetectorOptions = {}): DetectionResult {
  const entities = detectRegex(text, options.types ? { types: options.types } : {});
  const { redactedText } = redact(text, entities);
  return { entities, redactedText, glinerRan: false };
}
