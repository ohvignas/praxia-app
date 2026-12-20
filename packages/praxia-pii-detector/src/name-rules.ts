// Stratégie S6b (banc E3) : compléments à GLiNER pour les noms de personnes,
// appliqués seulement sur le chemin strict de `detect()`.
//   - règle de civilité (M., Mme, Me, Maître… suivi d'un mot capitalisé) ;
//   - liste de noms de famille (fichier externe, `PRAXIA_PII_SURNAMES_PATH`),
//     jamais en début de phrase, jamais un mot du lexique.
import { readFileSync, statSync } from "node:fs";
import { LEXICON_WORDS } from "./name-lexicon.js";
import type { PiiEntity } from "./types.js";

/** Un intervalle `[start, end)` dans le texte analysé. */
export interface Span {
  start: number;
  end: number;
}

/** Confiance des entités issues d'une règle (déterministe, mais non validée comme une regex d'identifiant). */
const RULE_CONFIDENCE = 0.9;

// Mot capitalisé suivi d'une frontière de mot : « FR » de « FR76 » n'en est pas un.
const CAPW = String.raw`\p{Lu}[\p{L}\p{M}]*(?:['’-][\p{L}\p{M}]+)*(?![\p{L}\p{M}\d])`;
// Espaces et tabulations seulement : un nom ne continue pas sur la ligne suivante.
const SP = String.raw`[ \t]+`;
const PART = String.raw`(?:(?:de la|de l['’]|de|du|des|van|von|der|den)${SP}|d['’])`;
// eslint-disable-next-line security/detect-non-literal-regexp -- source constante, sans entrée utilisateur
const CIVILITE_RE = new RegExp(
  String.raw`(?<![\p{L}\p{M}])(?:Me|M\.|MM\.|Mme|Mmes|Mlle|Maître|Monsieur|Madame|Mademoiselle)${SP}` +
    String.raw`(${PART}?${CAPW}(?:${SP}${PART}?${CAPW})*)`,
  "gu",
);

/**
 * Civilité suivie d'un ou plusieurs mots capitalisés (particules de, du, des,
 * de la, d', van, von, der, den tolérées). Un article seul (« Madame la
 * Présidente », « M. le Bâtonnier ») ne déclenche pas la règle.
 */
export function civiliteSpans(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(CIVILITE_RE)) {
    const name = m[1] ?? "";
    const start = m.index + m[0].length - name.length;
    out.push({ start, end: start + name.length });
  }
  return out;
}

/** Forme de comparaison : sans accents, en majuscules (« Lébrun » → « LEBRUN »). */
const norm = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
// eslint-disable-next-line security/detect-unsafe-regex -- chaque répétition consomme un séparateur (', ’, -) : pas de retour arrière exponentiel
const TOKEN_RE = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
const isCap = (w: string): boolean => /^\p{Lu}/u.test(w);
const isAllCaps = (w: string): boolean => w.length >= 2 && w === w.toUpperCase() && /\p{Lu}/u.test(w);
const LEXICON: ReadonlySet<string> = new Set(LEXICON_WORDS.map(norm));

/** Parties capitalisées d'un mot (« d'Aubigny » → AUBIGNY ; « Martin-Gallet » → MARTIN, GALLET). */
function parts(tok: string): string[] {
  return tok
    .split(/['’-]/u)
    .filter((p) => p.length >= 2 && isCap(p))
    .map(norm);
}

/** Début de texte, ou premier mot après `.`, `!` ou `?` (espaces ignorés). */
function isSentenceInitial(text: string, idx: number): boolean {
  for (let i = idx - 1; i >= 0; i--) {
    const c = text.charAt(i);
    if (/\s/u.test(c)) continue;
    return /[.!?]/u.test(c);
  }
  return true;
}

/**
 * Mots capitalisés dont une partie figure dans la liste de noms de famille,
 * sauf en début de phrase (un mot tout en capitales reste pris) et sauf les
 * mots du lexique (« Le » est aussi le nom Lê, « Conseil » un nom rare).
 */
export function surnameSpans(text: string, surnames: ReadonlySet<string>): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const tok = m[0];
    const p = parts(tok);
    if (p.length === 0) continue;
    if (!isAllCaps(tok) && isSentenceInitial(text, m.index)) continue;
    if (LEXICON.has(norm(tok))) continue;
    if (!p.some((x) => surnames.has(x) && !LEXICON.has(x))) continue;
    out.push({ start: m.index, end: m.index + tok.length });
  }
  return out;
}

const DETS: ReadonlySet<string> = new Set([
  "le", "la", "les", "l", "un", "une", "des", "du", "ce", "cet", "cette", "ces", "son", "sa",
  "ses", "mon", "ma", "mes", "notre", "nos", "votre", "vos", "leur", "leurs", "chaque", "aucun",
  "aucune",
]);
const PRONOUNS: ReadonlySet<string> = new Set([
  "je", "j", "me", "m", "il", "elle", "on", "nous", "vous", "ils", "elles",
]);
const CIVS: ReadonlySet<string> = new Set([
  "m", "mm", "me", "mme", "mmes", "mlle", "maître", "monsieur", "madame", "mademoiselle",
]);

// Mots de fonction ou d'institution : un article suivi de l'un d'eux désigne un
// rôle, jamais une personne (« le juge », « M. le Bâtonnier », « Le Garde des
// Sceaux »). Choisis prudemment : les mots du lexique qui sont aussi des noms
// de famille courants (Roi, Garde, Prince, Saint…) n'y sont PAS, pour garder
// « signé par Le Roi » ou « La Garde ».
const FUNCTIONAL: ReadonlySet<string> = new Set(
  [
    "président", "présidente", "premier", "première", "ministre", "ministère", "préfet",
    "préfète", "préfecture", "procureur", "procureure", "bâtonnier", "bâtonnière", "défenseur",
    "médiateur", "médiatrice", "gouvernement", "justice", "sceaux", "assemblée", "sénat", "cour",
    "conseil", "état", "code", "tribunal", "chambre", "section", "article", "loi", "décret",
    "ordonnance", "règlement", "convention", "république", "cassation", "appel", "ordre",
    "barreau", "juge", "juges", "greffe", "greffier", "greffière", "avocat", "avocate", "avocats",
    "conseiller", "conseillère", "magistrat", "magistrate", "huissier", "notaire", "expert",
    "experte", "témoin", "parquet", "juridiction", "commissaire", "officier", "maire", "directeur",
    "directrice", "demandeur", "demanderesse", "défendeur", "défenderesse", "requérant",
    "requérante", "intimé", "intimée", "appelant", "appelante", "prévenu", "prévenue",
  ].map(norm),
);
const AFTER_CIVILITE_RE =
  /(?:^|[^\p{L}\p{M}])(?:me|m\.|mm\.|mme|mmes|mlle|maître|monsieur|madame|mademoiselle)[ \t]+$/iu;

/** Le span commence juste après une civilité (« m. le gall », casse ignorée). */
export function followsCivilite(text: string, start: number): boolean {
  return AFTER_CIVILITE_RE.test(text.slice(Math.max(0, start - 16), start));
}

/**
 * Filtre « déterminant » sur un `person_name` GLiNER. Gardé s'il contient un
 * mot capitalisé hors lexique (un vrai nom). Écarté s'il se réduit à un pronom
 * (« je », « Me » de « Me semble-t-il »). Pour un span qui commence par un
 * déterminant, ou par une civilité suivie d'un déterminant :
 *   - écarté si la suite contient un mot de fonction (« le juge », « M. le
 *     Bâtonnier », « Son avocat ») ;
 *   - gardé s'il n'a aucune majuscule (« le gall », « mme du plessis » : un nom
 *     tapé en minuscules), s'il suit une civilité (« m. le gall »), ou si
 *     l'article précède un mot du lexique capitalisé (« Le Roi », « La Garde ») ;
 *   - écarté sinon (« Un charpentier », « Le président »).
 * Un nom sans déterminant (« garnier ») est gardé.
 */
export function keepGlinerPerson(value: string, afterCivilite = false): boolean {
  const toks = [...value.matchAll(TOKEN_RE)].map((m) => m[0]);
  const low = toks.map((w) => w.toLowerCase());
  const hasName = toks.some(
    (w, i) =>
      isCap(w) &&
      !DETS.has(low[i] ?? "") &&
      !LEXICON.has(norm(w)) &&
      parts(w).some((x) => !LEXICON.has(x)),
  );
  if (hasName) return true;
  const first = low[0] ?? "";
  if (toks.length === 1 && PRONOUNS.has(first)) return false;
  const lead = DETS.has(first) ? 1 : CIVS.has(first) && DETS.has(low[1] ?? "") ? 2 : 0;
  if (lead === 0) return true;
  const rest = toks.slice(lead);
  if (rest.some((w) => FUNCTIONAL.has(norm(w)))) return false;
  if (!/\p{Lu}/u.test(value) || afterCivilite) return true;
  return rest.some((w) => isCap(w) && LEXICON.has(norm(w)));
}

// Envoi en ligne : les sociétés ne sont pas masquées, mais GLiNER étiquette parfois « société » le nom d'une personne.
/** Annonce une personne : « les consorts Garcia », « la famille nguyen », « mme banque ». */
const PERSON_LEAD =
  /(?<![\p{L}\p{M}])(?:[ée]poux|[ée]pouse|consorts|famille|succession|veuve|h[ée]ritiers|me|m\.|mm\.|mme|mmes|mlle|ma[îi]tre|monsieur|madame|mademoiselle)[ \t]+/iu;
// eslint-disable-next-line security/detect-non-literal-regexp -- source constante, sans entrée utilisateur
const PERSON_LEAD_BEFORE = new RegExp(`${PERSON_LEAD.source}$`, "iu");
/** « associé de Kim Lê » : un associé est une personne ou une société ; dans le doute, masquée. */
const PARTNER_OF_BEFORE = /(?<![\p{L}\p{M}])associ[ée]e?s?[ \t]+(?:de[ \t]+|d['’])$/iu;
/** Mot qui désigne une société : « SAS Prunelier contre Colin » ne contient qu'une personne. */
const COMPANY_WORD =
  /(?<![\p{L}\p{M}])(?:sas|sasu|sarl|sa|sci|snc|eurl|selarl|selas|scp|soci[ée]t[ée]s?|st[ée]|cabinet|association|syndicat|mutuelle|compagnie|cie|groupe|ltd|gmbh)(?![\p{L}\p{M}])|&/iu;
/** Forme sociale ou mot de société juste avant ou juste après le nom : « la société Kervella », « Garnier SAS ». */
const COMPANY_BEFORE =
  /(?<![\p{L}\p{M}])(?:sas|sasu|sarl|sa|sci|snc|eurl|selarl|selas|scp|soci[ée]t[ée]s?|st[ée]|cabinet|association|syndicat|mutuelle|compagnie|cie|groupe|entreprise|[ée]tablissements|ets)[ \t]+[«"“]?$/iu;
const COMPANY_AFTER = /^[»"”]?[ \t]*(?:sas|sasu|sarl|sa|sci|snc|eurl|selarl|selas|scp|&)(?![\p{L}\p{M}])/iu;
/** « contre », « c/ » ou la barre d'un nom d'affaire (« affaire Perrin / Colin »), entre espaces. */
const VERSUS = /[ \t]+(?:contre|c?\/)[ \t]+/iu;
const VERSUS_BEFORE = /([\p{L}\p{M}'’-]+)[ \t]+(?:contre|c?\/)[ \t]+$/iu;
const VERSUS_AFTER = /^[ \t]+(?:contre|c?\/)[ \t]+([\p{L}\p{M}'’-]+)/iu;

/**
 * Personnes que GLiNER a étiquetées « société » et qu'une règle simple reconnaît : après une civilité ou un mot de
 * famille, ou face à un autre nom dans « X contre Y ». Seul le nom est rendu, sans le mot qui l'annonce.
 */
export function personsAmongOrganizations(text: string, entities: readonly PiiEntity[]): PiiEntity[] {
  /** L'autre partie est un nom : entité détectée, ou mot à majuscule qui n'ouvre pas la phrase. */
  const isName = (start: number, word: string): boolean =>
    entities.some((e) => e.start < start + word.length && start < e.end) ||
    isAllCaps(word) ||
    (isCap(word) && !isSentenceInitial(text, start));
  const out: PiiEntity[] = [];
  for (const o of entities) {
    if (o.type !== "organization" || text.slice(o.start, o.end) !== o.value) continue;
    const sides = o.value.split(VERSUS);
    let at = o.start;
    for (const side of sides) {
      const start = text.indexOf(side, at);
      const end = start + side.length;
      at = end;
      const lead = PERSON_LEAD.exec(side);
      const from = lead ? start + lead.index + lead[0].length : start;
      if (COMPANY_WORD.test(text.slice(from, end))) continue;
      const left = text.slice(Math.max(0, start - 48), start);
      const before = VERSUS_BEFORE.exec(left);
      const after = VERSUS_AFTER.exec(text.slice(end, end + 48));
      const opposed =
        (before !== null && isName(start - before[0].length, before[1] ?? "")) ||
        (after !== null && isName(end + after[0].length - (after[1] ?? "").length, after[1] ?? ""));
      // Sans forme sociale ni mot de société, dans le nom ou juste autour : masqué comme une personne.
      const company = COMPANY_BEFORE.test(left) || COMPANY_AFTER.test(text.slice(end, end + 16));
      if (company && !lead && !opposed && !PERSON_LEAD_BEFORE.test(left) && !PARTNER_OF_BEFORE.test(left)) continue;
      out.push({ type: "person_name", method: "rule", start: from, end, value: text.slice(from, end), confidence: RULE_CONFIDENCE });
    }
  }
  return out;
}

/** Taille maximale du fichier de noms (le top 5 000 INSEE fait ~50 Ko). */
export const SURNAMES_MAX_BYTES = 5 * 1024 * 1024;
// Une ligne = un nom : lettres, espaces, apostrophes, traits d'union.
const SURNAME_LINE_RE = /^[\p{L}\p{M}][\p{L}\p{M} '’-]*$/u;
const surnameCache = new Map<string, ReadonlySet<string>>();
const warned = new Set<string>();

type SurnamesUnavailable = "unset" | "unreadable" | "too_large" | "empty" | "invalid_format";

function warnOnce(reason: SurnamesUnavailable, path: string): void {
  const key = `${reason}\u0000${path}`;
  if (warned.has(key)) return;
  warned.add(key);
  // Ni chemin ni contenu (configuration locale) : seulement la cause.
  console.warn(
    `[pii-detector] surnames_list_unavailable reason=${reason} (S6b : règle liste et filtre « déterminant » désactivés)`,
  );
}

/**
 * Liste de noms de famille, un par ligne, lue depuis `PRAXIA_PII_SURNAMES_PATH`
 * (S6b : top 5 000 INSEE, fourni hors dépôt). Seule une liste valide est mise
 * en cache. Variable absente, fichier illisible, de plus de 5 Mo, vide ou d'un
 * autre format (une ligne qui n'est pas un nom) ⇒ `null` et un avertissement
 * par cause : la règle liste et le filtre « déterminant » sont désactivés, la
 * civilité continue. Après un échec, le fichier est relu au prochain appel.
 */
export function loadSurnames(
  path: string | undefined = process.env["PRAXIA_PII_SURNAMES_PATH"]?.trim(),
): ReadonlySet<string> | null {
  if (!path) {
    warnOnce("unset", "");
    return null;
  }
  const cached = surnameCache.get(path);
  if (cached) return cached;
  let raw: string;
  try {
    if (statSync(path).size > SURNAMES_MAX_BYTES) {
      warnOnce("too_large", path);
      return null;
    }
    raw = readFileSync(path, "utf8");
  } catch {
    warnOnce("unreadable", path);
    return null;
  }
  const lines = raw.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    warnOnce("empty", path);
    return null;
  }
  if (!lines.every((l) => SURNAME_LINE_RE.test(l))) {
    warnOnce("invalid_format", path);
    return null;
  }
  const list: ReadonlySet<string> = new Set(lines.map(norm));
  surnameCache.set(path, list);
  return list;
}

/**
 * Applique S6b aux entités GLiNER d'un texte : ajoute les noms trouvés par
 * les règles. Des spans règle et des `person_name` GLiNER qui se chevauchent
 * (en chaîne) deviennent un seul span (la rédaction ignore les
 * chevauchements) ; sans span règle, les spans GLiNER sont rendus tels quels.
 * Les autres types sont rendus tels quels.
 *
 * `surnames` à `null` (liste non chargée) : seule la civilité tourne, le
 * filtre « déterminant » est désactivé.
 *
 * `blockers` : les entités regex du même texte. Un span règle ne chevauche
 * jamais une regex ni une entité GLiNER d'un autre type : il est coupé juste
 * avant elle, ou écarté s'il commence dedans. Sinon la fusion produirait un
 * span que `mergeEntities` retire en entier (il chevauche la regex), et le nom
 * que GLiNER avait trouvé partirait en clair. Un `person_name` GLiNER qui
 * chevauche une de ces entités n'est pas fusionné (`mergeEntities` tranche).
 * Un span règle qui chevauche un `person_name` dont la valeur diffère du texte
 * (par exemple sans ses caractères de format) est écarté : GLiNER couvre déjà
 * ce nom, et deux spans chevauchants tronqueraient la rédaction.
 *
 * Coût : tris puis balayages linéaires (O(n log n)).
 */
export function applyNameRules(
  text: string,
  gliner: readonly PiiEntity[],
  blockers: readonly PiiEntity[],
  surnames: ReadonlySet<string> | null,
): PiiEntity[] {
  const others = gliner.filter((e) => e.type !== "person_name");
  const persons = gliner.filter(
    (e) =>
      e.type === "person_name" &&
      // I3 : sans liste, pas de filtre « déterminant » (le rappel baisserait sans la compensation de la liste).
      (surnames === null || keepGlinerPerson(e.value, followsCivilite(text, e.start))),
  );
  const walls = byStart([...blockers, ...others]);
  const rawRules = byStart([...civiliteSpans(text), ...(surnames ? surnameSpans(text, surnames) : [])]);

  // 1. Spans règle coupés avant la première entité qu'ils chevauchent.
  const clipped: Span[] = [];
  const wallScan = scanner(walls);
  for (const r of rawRules) {
    let cut = r.end;
    for (const w of wallScan(r)) cut = Math.min(cut, w.start);
    const s = cut === r.end ? r : clip(text, r, cut);
    if (s) clipped.push(s);
  }

  // 2. person_name : incohérents (valeur ≠ texte), bloqués (chevauchent une entité), fusionnables.
  const inconsistent: PiiEntity[] = [];
  const passthrough: PiiEntity[] = [];
  const mergeable: PiiEntity[] = [];
  const blockedScan = scanner(walls);
  for (const p of byStart(persons)) {
    if (text.slice(p.start, p.end) !== p.value) inconsistent.push(p);
    else if (blockedScan(p).length > 0) passthrough.push(p);
    else mergeable.push(p);
  }
  const inconsistentScan = scanner(inconsistent);
  const rules = byStart(clipped).filter((s) => inconsistentScan(s).length === 0);

  // 3. Balayage : chaque groupe de spans qui se chevauchent en chaîne.
  const out: PiiEntity[] = [...others, ...inconsistent, ...passthrough];
  const items = byStart<Span | PiiEntity>([...mergeable, ...rules]);
  let i = 0;
  while (i < items.length) {
    const group = [items[i]!];
    let end = items[i]!.end;
    for (i++; i < items.length && items[i]!.start < end; i++) {
      group.push(items[i]!);
      end = Math.max(end, items[i]!.end);
    }
    out.push(...mergeGroup(text, group));
  }
  return out;
}

const byStart = <T extends Span>(xs: readonly T[]): T[] => [...xs].sort((a, b) => a.start - b.start);
const isEntity = (x: Span | PiiEntity): x is PiiEntity => "type" in x;
const isWordChar = (c: string): boolean => /[\p{L}\p{M}\d]/u.test(c);

/**
 * Pour des requêtes triées par `start` croissant, rend les intervalles de
 * `sorted` (triés par `start`) qui chevauchent chaque requête. Le curseur
 * n'avance que sur les intervalles finis avant la requête courante, donc
 * avant toutes les suivantes.
 */
function scanner<T extends Span>(sorted: readonly T[]): (q: Span) => T[] {
  let lo = 0;
  return (q) => {
    while (lo < sorted.length && sorted[lo]!.end <= q.start) lo++;
    const hit: T[] = [];
    for (let j = lo; j < sorted.length && sorted[j]!.start < q.end; j++) {
      if (sorted[j]!.end > q.start) hit.push(sorted[j]!);
    }
    return hit;
  };
}

/**
 * Coupe `s` en `cut` sans couper un mot ni garder d'espace ou de ponctuation
 * en fin. `null` s'il ne reste rien (le span commençait dans l'entité).
 */
function clip(text: string, s: Span, cut: number): Span | null {
  let c = cut;
  while (c > s.start && isWordChar(text.charAt(c - 1)) && isWordChar(text.charAt(c))) c--;
  while (c > s.start && !/[\p{L}\p{M}]/u.test(text.charAt(c - 1))) c--;
  return c > s.start ? { start: s.start, end: c } : null;
}

/** Un groupe sans span règle, ou une règle contenue dans un seul person_name : rendu tel quel. */
function mergeGroup(text: string, group: readonly (Span | PiiEntity)[]): PiiEntity[] {
  const hits = group.filter(isEntity);
  if (hits.length === group.length) return hits;
  const start = Math.min(...group.map((x) => x.start));
  const end = Math.max(...group.map((x) => x.end));
  const sole = hits.length === 1 ? hits[0]! : null;
  if (sole && sole.start === start && sole.end === end) return [sole];
  return [
    {
      type: "person_name",
      method: hits.length > 0 ? "gliner" : "rule",
      start,
      end,
      value: text.slice(start, end),
      confidence: Math.max(RULE_CONFIDENCE, ...hits.map((e) => e.confidence)),
    },
  ];
}
