import { createHash, randomBytes } from "node:crypto";
import { GLINER_LOAD_MARGIN_MS, detect, detectSync, glinerReady, offsetSafe } from "./detector.js";
import type { DetectionResult, PiiEntity, PiiType } from "./types.js";
import { decodeJsonTexts, type KeyCollision, unescapeJsonLenient } from "./json-leaves.js";
import { entitiesForRange, packBatches } from "./batch.js";
import { countGlinerWindows } from "./gliner-span.js";
import { detectRegex } from "./regex-detector.js";
import { redact } from "./redact.js";

/**
 * Catégories masquées avant l'envoi en ligne : toutes, sauf les noms de sociétés (ADR-043). Une catégorie ajoutée à `PiiType` sans être rangée ici ne compile pas.
 */
const MASKED: Record<Exclude<PiiType, "organization">, true> = {
  person_name: true, address: true, phone: true, email: true, siret: true, siren: true, nir: true, rg_number: true,
  neq: true, ramq: true, nas: true, iban: true, credit_card: true,
};
const MASKED_TYPES = Object.keys(MASKED) as PiiType[];

export interface PseudonymizeOptions {
  /**
   * Mode strict : GLiNER absent ou en échec ⇒ rejet `GlinerUnavailableError`
   * (l'appelant n'envoie rien), jamais de repli sur les regex seules ; une
   * valeur connue qui survit au masquage ⇒ rejet `PseudonymizationLeakError`.
   * Défaut : STRICT (décision utilisateur, PR #358). Seul le flag de config
   * `PRAXIA_PREMIUM_REQUIRE_GLINER=0` le désactive (repli regex historique) ;
   * toute autre valeur, ou son absence, garde le mode strict.
   */
  requireGliner?: boolean;
  /**
   * Mode strict seulement : détections déjà faites, par texte (empreinte SHA-256 du
   * texte NFC), pour ne pas repasser GLiNER sur tout l'historique à chaque appel.
   * Seules les détections réussies y entrent. En mémoire, jamais persisté.
   */
  cache?: DetectionCache;
  /**
   * Plafond de durée de TOUT le masquage (ms). Dépassé ⇒ rejet
   * `PseudonymizationTimeoutError` (rien ne part). Défaut : `maskingTimeoutFor`.
   */
  timeoutMs?: number;
  /** Annulation par l'appelant : rejet `PseudonymizationTimeoutError`, plus aucun lot lancé. */
  signal?: AbortSignal;
}

/**
 * Durée estimée du masquage : 30 s, plus 2,5 s par fenêtre GLiNER des textes qui passeront
 * vraiment par GLiNER (hors cache, 2 lettres ou plus ; débit mesuré ~2 s par fenêtre).
 * Plafond total : 120 s. Une estimation au-delà est refusée TOUT DE SUITE (rien n'est
 * analysé, rien ne part) ; sinon le délai accordé est l'estimation, plus la marge de
 * chargement tant que le modèle n'est pas chargé (premier appel seulement).
 */
export const PII_MASKING_TIMEOUT_BASE_MS = 30_000;
export const PII_MASKING_TIMEOUT_PER_WINDOW_MS = 2_500;
export const PII_MASKING_TIMEOUT_MAX_MS = 120_000;

/** Textes distincts (NFC) qui iront à GLiNER : hors cache, au moins 2 lettres. */
function glinerTexts(texts: readonly string[], cache?: DetectionCache): string[] {
  const out = new Set<string>();
  for (const t of texts) {
    const n = t.normalize("NFC");
    if (needsGliner(n) && !cache?.get(n)) out.add(n);
  }
  return [...out];
}

function maskingEstimateMs(texts: readonly string[], cache?: DetectionCache): number {
  const pending = glinerTexts(texts, cache);
  if (pending.length === 0) return 0;
  return PII_MASKING_TIMEOUT_BASE_MS + PII_MASKING_TIMEOUT_PER_WINDOW_MS * countGlinerWindows(pending.join("\n\n"));
}

export function maskingTimeoutFor(leaves: readonly string[], cache?: DetectionCache): number {
  const budget = Math.min(
    Math.max(maskingEstimateMs(leaves, cache), PII_MASKING_TIMEOUT_BASE_MS),
    PII_MASKING_TIMEOUT_MAX_MS,
  );
  return budget + (glinerReady() ? 0 : GLINER_LOAD_MARGIN_MS);
}

/** Masquage plus long que son plafond : envoi refusé. Message sans contenu. */
export class PseudonymizationTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`pseudonymisation : plafond de ${Math.round(timeoutMs / 1000)} s dépassé ; envoi refusé`);
    this.name = "PseudonymizationTimeoutError";
  }
}

/**
 * Course entre le masquage et son échéance (ou l'annulation de l'appelant). À l'échéance, le
 * signal passé à `run` est annulé : aucun lot GLiNER suivant n'est lancé (l'inférence en
 * cours n'est pas annulable ; son issue tardive est ignorée).
 */
async function withDeadline<T>(
  run: (signal: AbortSignal) => Promise<T>,
  ms: number,
  external?: AbortSignal,
): Promise<T> {
  const error = new PseudonymizationTimeoutError(ms);
  if (external?.aborted) throw error;
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fire: () => void = () => undefined;
  const stop = new Promise<never>((_, reject) => {
    fire = () => {
      ctl.abort(error);
      reject(error);
    };
    timer = setTimeout(fire, ms);
    external?.addEventListener("abort", fire, { once: true });
  });
  const p = run(ctl.signal);
  p.catch(() => undefined);
  try {
    return await Promise.race([p, stop]);
  } finally {
    clearTimeout(timer);
    external?.removeEventListener("abort", fire);
  }
}

/** Cache borné (LRU) des détections strictes, par empreinte du texte. */
export interface DetectionCache {
  get(text: string): DetectionResult | undefined;
  set(text: string, result: DetectionResult): void;
  /** Nombre d'entrées (≤ `maxEntries`). */
  size?(): number;
}

export function createDetectionCache(options: { maxEntries?: number } = {}): DetectionCache {
  const max = Math.max(1, options.maxEntries ?? 2_000);
  const entries = new Map<string, DetectionResult>();
  const key = (text: string) => createHash("sha256").update(text).digest("hex");
  return {
    get(text) {
      const k = key(text);
      const hit = entries.get(k);
      if (hit) {
        entries.delete(k);
        entries.set(k, hit);
      }
      return hit;
    },
    set(text, result) {
      const k = key(text);
      entries.delete(k);
      entries.set(k, result);
      while (entries.size > max) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    size: () => entries.size,
  };
}

/** Flag de config du mode strict, lu à chaque appel (pas de cache). Strict sauf `"0"`. */
function requireGlinerFromConfig(): boolean {
  return process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"]?.trim() !== "0";
}

export interface PseudonymizeResult {
  masked: string;
  /** code → texte original. NE QUITTE JAMAIS le poste. */
  map: Record<string, string>;
}

export interface PseudonymizeManyResult {
  masked: string[];
  /** code → texte original (shared across all texts). NE QUITTE JAMAIS le poste. */
  map: Record<string, string>;
}

/**
 * Masque les PII d'une liste de textes avec UN SEUL salt, un compteur continu
 * et UNE carte partagée `valeur → code`. Cela garantit :
 *   1. Unicité globale : deux entités différentes dans deux messages distincts
 *      obtiennent des codes différents (⟦E1_<salt>⟧ vs ⟦E2_<salt>⟧), même si le
 *      salt est identique — plus de collision par écrasement de carte.
 *   2. Déduplication : une entité répétée dans plusieurs messages reçoit le MÊME
 *      code (la carte `valeur → code` est vérifiée avant d'en créer un nouveau).
 *
 * Détection : `detect()` applique la regex (structuré : email/téléphone/NIR/IBAN…)
 * PUIS le détecteur GLiNER enregistré (noms de personnes, adresses
 * contextuelles ; les noms de sociétés ne sont pas masqués, cf. `MASKED`). Par défaut, fail-safe : si `detect()` échoue, repli sur
 * `detectSync` (regex seule) sans exception. En mode strict (`requireGliner`),
 * l'absence ou l'échec de GLiNER fait REJETER l'appel : rien n'est masqué à moitié,
 * rien ne part.
 */
export async function pseudonymizeMessages(
  texts: readonly string[],
  options: PseudonymizeOptions = {},
): Promise<PseudonymizeManyResult> {
  // Détection sur les valeurs DÉCODÉES des textes JSON (sorties d'outils, arguments) :
  // jamais sur la forme sérialisée, où « \n » colle un `n` à la valeur suivante.
  // Lève RangeError sur une imbrication structurelle hors pile (requête illisible).
  const decoded = decodeJsonTexts(texts);
  const scanned = [...decoded.leaves, ...decoded.checks.map((c) => c.decoded)];
  // Estimation au-delà du plafond : refus immédiat, plutôt que d'attendre l'échéance.
  if (maskingEstimateMs(scanned, options.cache) > PII_MASKING_TIMEOUT_MAX_MS) {
    throw new PseudonymizationTimeoutError(PII_MASKING_TIMEOUT_MAX_MS);
  }
  const { masked, map } = await withDeadline(
    (signal) => pseudonymizeLeaves(decoded.leaves, options, decoded.checks, signal),
    options.timeoutMs ?? maskingTimeoutFor(scanned, options.cache),
    options.signal,
  );
  return { masked: decoded.rebuild(masked, keyCodeMinter(map)), map };
}

/**
 * Collision de clés d'objet (« Jean Dupont » et « JEAN DUPONT » masquées en un même code) :
 * la clé qui arrive en second devient un code propre, réidentifié EXACTEMENT en sa clé
 * d'origine (jamais de suffixe « #2 » ni de suffixe d'origine retiré).
 */
function keyCodeMinter(map: Record<string, string>): KeyCollision {
  let salt = "";
  let counter = 0;
  for (const code of Object.keys(map)) {
    const m = /^⟦E(\d+)_([0-9a-f]+)⟧$/u.exec(code);
    if (!m) continue;
    salt = m[2] ?? salt;
    counter = Math.max(counter, Number(m[1]));
  }
  if (!salt) salt = randomBytes(4).toString("hex");
  const byOriginal = new Map<string, string>();
  return (original) => {
    let code = byOriginal.get(original);
    if (!code) {
      code = `⟦E${++counter}_${salt}⟧`;
      byOriginal.set(original, code);
      map[code] = original;
    }
    return code;
  };
}

type Check = { leaf: number; decoded: string };

/**
 * Textes libres partis tels quels malgré des échappements simples (`\n` littéral) : leur
 * version aux échappements décodés a été analysée à part. Une valeur qui y est trouvée et
 * qui subsiste dans ce qui partirait (telle quelle, échappée JSON, ou une fois les
 * échappements décodés) ⇒ refus : l'ambiguïté se règle toujours vers « rien ne part ».
 */
function assertChecksMasked(
  masked: readonly string[],
  checks: readonly Check[],
  detections: readonly DetectionResult[],
): void {
  checks.forEach((c, i) => {
    const out = masked[c.leaf] ?? "";
    for (const e of detections[i]?.entities ?? []) {
      const v = e.value.trim();
      if (v.length === 0) continue;
      if (
        out.includes(v) ||
        out.includes(JSON.stringify(v).slice(1, -1)) ||
        unescapeJsonLenient(out).includes(v)
      ) {
        throw new PseudonymizationLeakError(c.leaf);
      }
    }
  });
}

async function pseudonymizeLeaves(
  texts: readonly string[],
  options: PseudonymizeOptions,
  checks: readonly Check[] = [],
  signal?: AbortSignal,
): Promise<PseudonymizeManyResult> {
  const strict = options.requireGliner ?? requireGlinerFromConfig();
  if (texts.length === 0) return { masked: [], map: {} };
  if (strict) return pseudonymizeStrict(texts, options.cache, checks, signal);

  // Single salt shared across the whole conversation
  const salt = randomBytes(4).toString("hex");
  // Shared state: value→code (dedup) and continuous counter
  const valueToCode: Record<string, string> = {};
  const map: Record<string, string> = {};
  let counter = 0;

  const masked: string[] = [];

  for (const text of texts) {
    signal?.throwIfAborted();
    let detection: DetectionResult;
    try {
      detection = await detect(text, { types: MASKED_TYPES });
    } catch {
      // Repli regex pur : on ne laisse JAMAIS une panne du détecteur bloquer
      // l'envoi ni fuiter du texte non masqué. Aucune valeur sensible loggée.
      detection = detectSync(text, { enableGliner: false });
    }

    const values = [...new Set(
      detection.entities
        .map((e) => e.value)
        .filter((s) => s.length > 0),
    )].sort((a, b) => b.length - a.length); // longest first → avoid partial overlaps

    let maskedText = text;
    for (const value of values) {
      if (!maskedText.includes(value)) continue;
      // Reuse existing code if this value was already seen in a prior message (dedup)
      let code = valueToCode[value];
      if (!code) {
        code = `⟦E${++counter}_${salt}⟧`;
        valueToCode[value] = code;
        map[code] = value;
      }
      maskedText = maskedText.split(value).join(code);
    }
    masked.push(maskedText);
  }
  assertChecksMasked(masked, checks, checks.map((c) => detectSync(c.decoded, { enableGliner: false })));
  return { masked, map };
}

/** Feuille qui mérite GLiNER : au moins 2 lettres (« Li », « Wu ») ; sinon la regex suffit. */
function needsGliner(text: string): boolean {
  return /\p{L}\P{L}*\p{L}/u.test(text);
}

/**
 * Entités regex + GLiNER d'une feuille : une entité non regex qui chevauche une regex est
 * écartée, sauf si elle est incohérente (valeur ≠ texte à ses offsets) : seule sa valeur
 * compte alors, et l'écarter laisserait partir le nom en clair.
 */
function mergeEntities(text: string, regex: PiiEntity[], other: PiiEntity[]): PiiEntity[] {
  const kept = other.filter(
    (o) => text.slice(o.start, o.end) !== o.value || !regex.some((r) => o.start < r.end && r.start < o.end),
  );
  return [...regex, ...kept].sort((a, b) => a.start - b.start || b.end - a.end);
}

/**
 * Détection stricte de toutes les feuilles (I5) : cache d'abord ; les feuilles de moins de
 * 2 lettres passent à la regex seule ; les autres, dédupliquées, sont
 * regroupées en lots (`packBatches`) : un appel GLiNER par lot, entités ramenées à chaque
 * feuille par offsets. La regex tourne toujours feuille par feuille (un séparateur ne doit
 * jamais coller deux numéros). Un échec GLiNER rejette tout. L'échéance (signal annulé) est
 * vérifiée avant chaque lot : après un refus pour délai, plus aucun lot n'est lancé.
 */
async function detectStrictAll(
  texts: readonly string[],
  cache?: DetectionCache,
  signal?: AbortSignal,
): Promise<DetectionResult[]> {
  const results: Array<DetectionResult | undefined> = new Array<DetectionResult | undefined>(texts.length);
  const pending = new Map<string, number[]>();
  texts.forEach((t, i) => {
    const hit = cache?.get(t);
    if (hit) results[i] = hit;
    else if (!needsGliner(t)) results[i] = detectSync(t, { enableGliner: false });
    else {
      const list = pending.get(t);
      if (list) list.push(i);
      else pending.set(t, [i]);
    }
  });
  const unique = [...pending.keys()].map((text, index) => ({ index, text }));
  for (const batch of packBatches(unique)) {
    signal?.throwIfAborted();
    // Rejette GlinerUnavailableError si GLiNER est absent, plante ou dépasse le délai.
    const d = await detect(batch.text, { requireGliner: true, types: MASKED_TYPES });
    const nonRegex = d.entities.filter((e) => e.method !== "regex");
    for (const r of batch.ranges) {
      const text = unique[r.index]?.text ?? "";
      let res: DetectionResult;
      if (batch.ranges.length === 1) res = d;
      else {
        const entities = mergeEntities(text, detectRegex(text), entitiesForRange(nonRegex, text, r, batch.text));
        res = {
          entities,
          redactedText: redact(text, offsetSafe(text, entities)).redactedText,
          glinerRan: true,
          ...(d.nameRules ? { nameRules: d.nameRules } : {}),
        };
      }
      cache?.set(text, res);
      for (const i of pending.get(text) ?? []) results[i] = res;
    }
  }
  return results.map((r) => r ?? { entities: [], redactedText: "", glinerRan: false });
}

/**
 * Après masquage, sur le texte NFKC sans caractères invisibles (U+200B, chiffres pleine
 * largeur « ０６ », ligatures), puis aux échappements JSON décodés : un motif regex qui
 * n'apparaît qu'ainsi a échappé au masquage ⇒ fuite.
 */
function normalizedResidueLeaks(out: string): boolean {
  const base = out.replace(CODE, " ");
  const residue = base.replace(IGNORABLES, "").normalize("NFKC");
  if (residue !== base && detectRegex(residue).length > 0) return true;
  // Échappements JSON restés dans ce qui part (« \n06 12… », « 0\u0036… ») : décodés, un
  // motif regex qui apparaît ⇒ fuite.
  const unescaped = unescapeJsonLenient(residue);
  return unescaped !== residue && detectRegex(unescaped).length > 0;
}

/**
 * Normalisation avant un contrôle regex (pare-feu, définitions d'outils) : sans caractères
 * invisibles (U+200B, U+00AD…), NFKC (chiffres pleine largeur, « ［at］ »).
 */
export function normalizeForPiiScan(text: string): string {
  return text.replace(IGNORABLES, "").normalize("NFKC");
}

/** Civilités et titres : jamais masqués seuls (ce ne sont pas des composants du nom). */
const CIVILITES = new Set([
  "maître", "maitre", "me", "madame", "mme", "mademoiselle", "mlle", "monsieur", "mr",
  "mrs", "ms", "miss", "docteur", "dr", "professeur", "pr", "sir", "lady", "madam",
]);

/**
 * Mots-outils français : jamais propagés seuls (« Le » de « Jean Le Roux »
 * masquerait tous les « Le » en début de phrase). Liste volontairement
 * courte : « Do », « Ben », « Al », « Van », « Da »… sont de vrais composants
 * de nom et sont propagés.
 * Limite connue : un nom de famille qui EST un de ces mots (« Le », « De »,
 * « Du ») n'est pas propagé seul ; il reste masqué dans la valeur complète
 * détectée (« Jean Le », « Paul Du »).
 */
const PARTICULES = new Set([
  "le", "la", "les", "de", "du", "des", "et", "ou", "en", "au", "aux", "un", "une",
]);

/**
 * Composants propagables d'un nom de personne : mots de 2 lettres ou plus
 * (Li, Ng, Wu…), hors civilités et particules, quelle que soit leur casse
 * (un nom détecté en minuscules, « jean dupont », est aussi propagé).
 */
function nameComponents(value: string): string[] {
  return value
    .split(/[\s\-\u2010\u2011'’.,]+/u)
    .filter((w) => {
      const lower = w.toLocaleLowerCase("fr");
      return (
        [...w].length >= 2 && /^\p{L}/u.test(w) && !CIVILITES.has(lower) && !PARTICULES.has(lower)
      );
    });
}

/**
 * Variantes de casse d'un composant : Capitalisé, MAJUSCULES, et la forme
 * d'origine seulement si elle commence par une majuscule. Jamais la forme
 * minuscule, et pas de flag `i` : « pierre » (nom commun) reste en clair.
 */
function caseVariants(word: string): string[] {
  const [first = "", ...rest] = [...word];
  const capitalized = first.toLocaleUpperCase("fr") + rest.join("").toLocaleLowerCase("fr");
  const variants = [capitalized, word.toLocaleUpperCase("fr")];
  if (/^\p{Lu}/u.test(word)) variants.push(word);
  return variants;
}

/**
 * Formes connues d'une valeur détectée : NFC, sans caractères de format.
 * U+200B (espace sans chasse) donne deux formes : retiré (« JeanDupont ») et
 * remplacé par une espace (« Jean Dupont », dont les composants se propagent).
 * Chaque forme est aussi ajoutée en NFKC : « Gri\uFB03n » (ligature) masque
 * « Griffin ». Le sens inverse (valeur sans ligature, texte avec) n'est pas
 * couvert.
 * Limites de casse connues : « ß » devient « SS » en MAJUSCULES (« STRAß »
 * écrit « STRASS » est trouvé, « Straße » écrit « Strasse » ne l'est pas) ; le
 * i turc (« İ », « ı ») est mis en casse selon les règles françaises.
 */
function valueForms(raw: string): string[] {
  const nfc = raw.normalize("NFC");
  const forms = new Set<string>();
  for (const f of [
    nfc.replace(IGNORABLES, "").normalize("NFC"),
    nfc.replace(/\u200B/gu, " ").replace(IGNORABLES, "").normalize("NFC").trim(),
  ]) {
    if (f.length > 0) {
      forms.add(f);
      forms.add(f.normalize("NFKC"));
    }
  }
  return [...forms];
}

/**
 * Clé de code : une même valeur (NFC/NFD/NFKC — ligatures —, avec ou sans
 * ignorables, quelle que soit sa casse) garde un seul code, pour que le LLM voie une seule entité.
 */
function codeKey(matched: string): string {
  return matched.replace(IGNORABLES, "").normalize("NFKC").toLocaleLowerCase("fr");
}

const WORD_CHAR = /[\p{L}\p{M}\p{N}_]/u;

/**
 * Ignorables : caractères de format (\p{Cf} : U+00AD, U+200B, ZWJ, LRM…) et
 * Default_Ignorable_Code_Point (U+034F CGJ, U+FE00-FE0F sélecteurs de variante…).
 */
const IGNORABLES = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
const IGNORABLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/u;
const MARK = /\p{M}/u;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Mode strict (premium) en deux passes :
 *   1. détection GLiNER stricte sur TOUS les messages, ramenés en NFC (un
 *      échec rejette tout, rien ne part) ; les composants de chaque `person_name` (mots de 2+
 *      lettres, hors civilités et particules) sont ajoutés aux valeurs connues
 *      en Capitalisé et MAJUSCULES (plus la casse d'origine si elle commence
 *      par une majuscule ; jamais la forme minuscule) ;
 *   2. remplacement de toutes les valeurs connues dans tous les messages (une
 *      regex par valeur, bornes de mot ; à position égale la plus longue
 *      l'emporte, sans chevauchement) : un nom vu une fois
 *      est masqué partout, y compris le nom de famille seul dans un autre message.
 *      Le texte envoyé n'est pas normalisé : seules les valeurs le sont (NFC,
 *      sans Cf), puis cherchées en NFC et en NFD, Cf transparents. Une même
 *      valeur garde un seul code, toutes casses confondues (« VAILLANCOURT »
 *      et « Vaillancourt ») ; le rehydrate rend la première forme rencontrée
 *      (octets d'origine de cette occurrence).
 *   3. garde-fou par message : si une valeur connue subsiste (texte ni NFC ni
 *      NFD, singletons canoniques), le message est remasqué sans ignorables et
 *      en NFC (il part alors sous cette forme) ; si elle subsiste encore, rejet
 *      `PseudonymizationLeakError` : rien ne part.
 * Sur-masquage accepté (on préfère masquer trop que laisser fuiter) : un
 * composant qui est aussi un mot courant est masqué partout, en Capitalisé et
 * MAJUSCULES (« Ma Lin » masque « Ma demande » ; « DE LA TOUR » masque « Tour »
 * dans « La Tour Eiffel »).
 */
async function pseudonymizeStrict(
  texts: readonly string[],
  cache?: DetectionCache,
  checks: readonly Check[] = [],
  signal?: AbortSignal,
): Promise<PseudonymizeManyResult> {
  // Détection sur le texte en NFC (« Bérard » en NFD pourrait échapper au modèle) ;
  // seules les valeurs servent ensuite, pas les offsets. Les versions décodées des
  // feuilles non décodables sont analysées dans le même passage.
  const all = await detectStrictAll(
    [...texts, ...checks.map((c) => c.decoded)].map((t) => t.normalize("NFC")),
    cache,
    signal,
  );
  signal?.throwIfAborted();
  const detections = all.slice(0, texts.length);
  const checkDetections = all.slice(texts.length);
  const result = maskKnown(texts, [...detections, ...checkDetections]);
  result.masked.forEach((out, index) => {
    if (normalizedResidueLeaks(out)) throw new PseudonymizationLeakError(index);
  });
  assertChecksMasked(result.masked, checks, checkDetections);
  return result;
}

function maskKnown(
  texts: readonly string[],
  detections: readonly DetectionResult[],
): PseudonymizeManyResult {

  // Passe 2 : valeurs ramenées en NFC sans Cf ; textes laissés tels quels.
  const known = new Set<string>();
  for (const d of detections) {
    for (const e of d.entities) {
      for (const value of valueForms(e.value)) {
        known.add(value);
        if (e.type !== "person_name") continue;
        for (const c of nameComponents(value)) for (const v of caseVariants(c)) known.add(v);
      }
    }
  }
  if (known.size === 0) return { masked: [...texts], map: {} };
  // « Bérard » écrit en NFD dans le texte : chercher aussi la forme NFD.
  for (const k of [...known]) known.add(k.normalize("NFD"));

  const salt = randomBytes(4).toString("hex");
  const valueToCode = new Map<string, string>();
  const map: Record<string, string> = {};
  let counter = 0;
  // Un essai de masquage ne réserve ses nouveaux codes qu'une fois accepté par
  // le garde-fou : un essai rejeté ne laisse ni trou de numérotation ni forme
  // non NFC dans la carte.
  const attempt = (t: string, re: readonly ValueMatcher[]) => {
    const pending = new Map<string, { code: string; value: string }>();
    const out = maskWith(t, re, (value) => {
      const key = codeKey(value);
      const existing = valueToCode.get(key) ?? pending.get(key)?.code;
      if (existing) return existing;
      const code = `⟦E${counter + pending.size + 1}_${salt}⟧`;
      pending.set(key, { code, value });
      return code;
    });
    const commit = (): string => {
      for (const [key, { code, value }] of pending) {
        valueToCode.set(key, code);
        map[code] = value;
      }
      counter += pending.size;
      return out;
    };
    return { out, commit };
  };
  // I2 : une grosse alternance devient lente au-delà de quelques dizaines de
  // valeurs (V8 repasse à l'interpréteur ; processus main, synchrone). Une
  // petite regex par valeur, compilée une fois par appel, et un préfiltre par
  // squelette : seules les valeurs dont le squelette figure dans celui du
  // message sont cherchées dans ce message.
  const skeletonOf = new Map<string, string>();
  for (const k of known) skeletonOf.set(k, skeleton(k));
  const matchers = new Map<string, ValueMatcher>();
  const matcherOf = (value: string): ValueMatcher => {
    let m = matchers.get(value);
    if (!m) {
      m = compileValue(value);
      matchers.set(value, m);
    }
    return m;
  };

  const masked = texts.map((text, index) => {
    const skel = skeleton(text);
    const present = [...known].filter((k) => skel.includes(skeletonOf.get(k) ?? k));
    if (present.length === 0) return text;
    const re = present.map(matcherOf);
    const first = attempt(text, re);
    if (!leaks(first.out, re)) return first.commit();
    // Repli : texte ni NFC ni NFD (« ê » précomposé + U+0303, singletons
    // K U+212A, Å U+212B, Ω U+2126…) ; ce message est alors envoyé sans
    // ignorables et en NFC (un CGJ entre « ê » et le tilde bloquerait la
    // composition).
    const retry = attempt(text.replace(IGNORABLES, "").normalize("NFC"), re);
    if (!leaks(retry.out, re)) return retry.commit();
    throw new PseudonymizationLeakError(index);
  });
  return { masked, map };
}

interface ValueMatcher {
  /** Insensible à la casse : « DuPont », « MacDonald » (casse interne mixte). */
  insensitive: RegExp;
  /** Sensible à la casse, collant (`y`) : la forme connue exacte à une position donnée. */
  exact: RegExp;
  /** Premier / dernier point de code lettre ou chiffre : borne de mot exigée de ce côté. */
  head: boolean;
  tail: boolean;
}

/**
 * Les deux regex d'une valeur (sans ignorables) : le littéral seul, sans
 * classes Unicode ni assertions, que V8 compile et exécute vite ; les bornes
 * de mot sont vérifiées à part (boundaryOk).
 */
function compileValue(value: string): ValueMatcher {
  const src = escapeRegExp(value);
  // Premier et dernier POINT DE CODE (charAt/slice couperaient une lettre astrale).
  const cps = [...value];
  return {
    /* eslint-disable security/detect-non-literal-regexp -- valeur échappée par escapeRegExp */
    insensitive: new RegExp(src, "giu"),
    exact: new RegExp(src, "yu"),
    /* eslint-enable security/detect-non-literal-regexp */
    head: WORD_CHAR.test(cps[0] ?? ""),
    tail: WORD_CHAR.test(cps.at(-1) ?? ""),
  };
}

/** Point de code qui se termine juste avant `i` ("" au début). */
function cpBefore(s: string, i: number): string {
  if (i <= 0) return "";
  const c = s.charCodeAt(i - 1);
  return c >= 0xdc00 && c <= 0xdfff && i >= 2 ? s.slice(i - 2, i) : s.slice(i - 1, i);
}

/** Point de code qui commence à `i` ("" à la fin). */
function cpAt(s: string, i: number): string {
  const c = s.codePointAt(i);
  return c === undefined ? "" : String.fromCodePoint(c);
}

/**
 * Bornes de mot sur le texte d'origine : pas de lettre, marque, chiffre ou `_`
 * juste avant ; après, des marques combinantes parasites (« Dupont » + U+0301)
 * ne font pas rejeter la correspondance (elles restent dans le texte, hors du
 * code), mais une lettre ou un chiffre derrière elles, si. Un ignorable
 * (U+200B, ZWJ…) compte comme séparateur.
 */
function boundaryOk(text: string, start: number, end: number, mt: ValueMatcher): boolean {
  if (mt.head && WORD_CHAR.test(cpBefore(text, start)) && !afterSimpleEscape(text, start)) return false;
  if (!mt.tail) return true;
  let j = end;
  let c = cpAt(text, j);
  while (c && MARK.test(c)) {
    j += c.length;
    c = cpAt(text, j);
  }
  return !WORD_CHAR.test(c);
}

/**
 * `i` suit un échappement simple littéral (`\n`, `\t`, `\r`, `\b`, `\f` : barre oblique
 * inverse non échappée) : « \n06 12… » ou « \nJean » dans un texte libre ; la lettre de
 * l'échappement n'est pas une lettre du mot, la borne de mot est là.
 */
function afterSimpleEscape(text: string, i: number): boolean {
  if (i < 2 || !"nrtbf".includes(text[i - 1] ?? "")) return false;
  let slashes = 0;
  for (let k = i - 2; k >= 0 && text[k] === "\\"; k -= 1) slashes += 1;
  return slashes % 2 === 1;
}

/**
 * Le texte sans ignorables, et pour chaque unité UTF-16 gardée sa position
 * dans le texte d'origine (`null` : aucun ignorable, positions identiques).
 * Les ignorables sont ainsi transparents (« Hor » + U+00AD + « tense ») sans
 * être retirés du texte envoyé (emojis composés, ZWNJ, LRM, RLM intacts).
 */
function stripIgnorables(text: string): { stripped: string; origin: number[] | null } {
  if (!IGNORABLE.test(text)) return { stripped: text, origin: null };
  let stripped = "";
  const origin: number[] = [];
  let i = 0;
  for (const ch of text) {
    if (!IGNORABLE.test(ch)) {
      stripped += ch;
      for (let k = 0; k < ch.length; k++) origin.push(i + k);
    }
    i += ch.length;
  }
  return { stripped, origin };
}

/**
 * Remplace les valeurs connues. Une correspondance insensible à la casse est
 * acceptée si elle contient une majuscule (« DuPont » pour « Dupont ») ; tout
 * en minuscules, seules les formes connues exactes y sont remplacées
 * (« la pierre » reste en clair, un nom détecté en minuscules reste masqué).
 */
function maskWith(
  text: string,
  re: readonly ValueMatcher[],
  onMatch: (value: string) => string,
): string {
  let out = "";
  let last = 0;
  for (const m of acceptedMatches(text, re)) {
    out += text.slice(last, m.index) + onMatch(m.value);
    last = m.index + m.value.length;
  }
  return out + text.slice(last);
}

/**
 * Correspondances acceptées, de gauche à droite, sans chevauchement. Chaque
 * valeur est cherchée seule, à chaque point de code (les correspondances qui se
 * chevauchent sont toutes collectées) ; une correspondance insensible à la
 * casse est gardée si elle contient une majuscule ou si la forme exacte est là
 * (« paul jean dupont » avec « jean dupont » connu). Puis tri par début, la
 * plus longue d'abord, et on écarte ce qui chevauche une correspondance gardée.
 */
function acceptedMatches(
  text: string,
  re: readonly ValueMatcher[],
): { index: number; value: string }[] {
  const { stripped, origin } = stripIgnorables(text);
  const at = (k: number): number => (origin ? (origin[k] ?? text.length) : k);
  const candidates: { index: number; value: string }[] = [];
  for (const mt of re) {
    const { insensitive: ins, exact: ex } = mt;
    ins.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = ins.exec(stripped))) {
      let len = 0;
      if (/\p{Lu}/u.test(m[0])) {
        len = m[0].length;
      } else {
        ex.lastIndex = m.index;
        len = ex.exec(stripped)?.[0].length ?? 0;
      }
      if (len > 0) {
        const start = at(m.index);
        const end = at(m.index + len - 1) + 1;
        if (boundaryOk(text, start, end, mt)) {
          candidates.push({ index: start, value: text.slice(start, end) });
        }
      }
      ins.lastIndex = m.index + cpAt(stripped, m.index).length;
    }
  }
  candidates.sort((a, b) => a.index - b.index || b.value.length - a.value.length);
  const found: { index: number; value: string }[] = [];
  let end = 0;
  for (const c of candidates) {
    if (c.index < end) continue;
    found.push(c);
    end = c.index + c.value.length;
  }
  return found;
}

/**
 * Minuscules dont le pliage de casse simple (celui de la regex `i`) diffère :
 * ſ, sigma final, micro, iota souscrit, variantes grecques, ẛ, cyrillique ᲀ-ᲈ.
 */
const FOLD: Readonly<Record<string, string>> = {
  "\u017F": "\u0073",
  "\u03C2": "\u03C3",
  "\u00B5": "\u03BC",
  "\u0345": "\u03B9",
  "\u1FBE": "\u03B9",
  "\u03D0": "\u03B2",
  "\u03D1": "\u03B8",
  "\u03D5": "\u03C6",
  "\u03D6": "\u03C0",
  "\u03F0": "\u03BA",
  "\u03F1": "\u03C1",
  "\u03F5": "\u03B5",
  "\u1E9B": "\u1E61",
  "\u1C80": "\u0432",
  "\u1C81": "\u0434",
  "\u1C82": "\u043E",
  "\u1C83": "\u0441",
  "\u1C84": "\u0442",
  "\u1C85": "\u0442",
  "\u1C86": "\u044A",
  "\u1C87": "\u0463",
  "\u1C88": "\uA64B",
};
// U+0345 (marque combinante) hors de la classe.
const FOLD_RE = /[\u017F\u03C2\u00B5\u1FBE\u03D0\u03D1\u03D5\u03D6\u03F0\u03F1\u03F5\u1E9B\u1C80\u1C81\u1C82\u1C83\u1C84\u1C85\u1C86\u1C87\u1C88]|\u0345/gu;

/**
 * Squelette d'un texte pour le préfiltre : sans ignorables, NFC, minuscules,
 * puis pliage des minuscules qui ne sont pas leur propre forme pliée (ſ → s,
 * ς → σ…), comme la regex `i`. Toute correspondance possible d'une valeur a
 * le squelette de cette valeur, contenu dans celui du texte (sur-ensemble),
 * sauf une marque combinante qui suit la valeur et se compose avec sa
 * dernière lettre (« Andre » + U+0301 = « André », un autre nom : pas de
 * fuite de la valeur).
 */
function skeleton(s: string): string {
  return s
    .replace(IGNORABLES, "")
    .normalize("NFC")
    .toLocaleLowerCase("fr")
    .replace(FOLD_RE, (c) => FOLD[c] ?? c);
}

/** Codes déjà posés par le masquage. */
const CODE = /⟦E\d+_[0-9a-f]+⟧/gu;

/**
 * Garde-fou après masquage : codes retirés, ignorables retirés, NFC, puis le
 * même parcours que le masquage (acceptedMatches). Une correspondance = une
 * valeur connue a survécu au masquage.
 */
function leaks(masked: string, re: readonly ValueMatcher[]): boolean {
  const residue = masked.replace(CODE, " ").replace(IGNORABLES, "").normalize("NFC");
  return acceptedMatches(residue, re).length > 0;
}

/**
 * Mode strict : une valeur connue subsiste dans un message même après le
 * remasquage en NFC ⇒ l'envoi est refusé. Le message d'erreur ne contient
 * jamais le texte, seulement l'index du message.
 */
export class PseudonymizationLeakError extends Error {
  readonly messageIndex: number;
  constructor(messageIndex: number) {
    super(
      `pseudonymisation : une valeur connue subsiste dans le message ${messageIndex} après masquage ; envoi refusé`,
    );
    this.name = "PseudonymizationLeakError";
    this.messageIndex = messageIndex;
  }
}

/**
 * Masque les PII de `text` avant un envoi cloud.
 * Délègue à `pseudonymizeMessages` (implémentation unique) et préserve le
 * contrat `{ masked: string; map }` attendu par les appelants existants.
 */
export async function pseudonymize(text: string): Promise<PseudonymizeResult> {
  const { masked, map } = await pseudonymizeMessages([text]);
  // masked has exactly one element (we passed a single-element array)
  return { masked: masked[0] ?? text, map };
}

export function rehydrate(text: string, map: Record<string, string>): string {
  let out = text;
  for (const [code, value] of Object.entries(map)) out = out.split(code).join(value);
  return out;
}

/** Réidentifieur de flux : `push` rend ce qui est sûr, `flush` le reste en fin de flux. */
export interface StreamRehydrator {
  push(delta: string): string;
  flush(): string;
}

/** Longueur max d'un jeton `⟦E<n>_<sel>⟧` (sel 8 hex, n ≤ 10 chiffres) : au-delà, un « ⟦ » n'en est pas un. */
const MAX_CODE_LENGTH = 24;

/**
 * Réidentifie un flux de morceaux (réponse streamée du modèle). Un jeton peut arriver
 * coupé (« ⟦E1_0a » puis « 1b2c3d⟧ ») : à partir du dernier « ⟦ » non fermé, la fin
 * du morceau est retenue jusqu'au morceau suivant (au plus `MAX_CODE_LENGTH`
 * caractères). `jsonEscape` : la valeur est insérée échappée JSON (arguments d'outil,
 * qui sont du JSON partiel).
 */
export function createStreamRehydrator(
  map: Record<string, string>,
  options: { jsonEscape?: boolean } = {},
): StreamRehydrator {
  const effective = options.jsonEscape
    ? Object.fromEntries(Object.entries(map).map(([c, v]) => [c, JSON.stringify(v).slice(1, -1)]))
    : map;
  let held = "";
  return {
    push(delta) {
      const text = held + delta;
      const open = text.lastIndexOf("⟦");
      if (open >= 0 && !text.includes("⟧", open) && text.length - open <= MAX_CODE_LENGTH) {
        held = text.slice(open);
        return rehydrate(text.slice(0, open), effective);
      }
      held = "";
      return rehydrate(text, effective);
    },
    flush() {
      const rest = held;
      held = "";
      return rehydrate(rest, effective);
    },
  };
}
