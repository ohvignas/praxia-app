import { describe, it, expect } from "vitest";
import { maskCitations } from "../../../src/api/v1/praxia/agent/citation-guard";
import type { UIMessageChunk } from "ai";
import { createCitationSources, stripEcho } from "../../../src/api/v1/praxia/agent/citation-sources";
import { bySize, c, runStream, type Kind } from "./citation-stream-helpers";

/**
 * Fuzz du masquage par partie entière (graine fixe, 3 000 cas). Textes juridiques aléatoires
 * (éléments sourcés et non sourcés, éléments coupés par `\n\n` ou `\n`, longs paragraphes), 1 à 3
 * parties text/reasoning entrelacées, découpage aléatoire (caractère, blocs, paragraphes, bloc
 * unique), sorties d'outil de lecture arrivant entre deux chunks d'une partie ouverte (A3).
 * Propriété : chaque partie sort EXACTEMENT `maskCitations(texte de la partie, index à sa fin)`.
 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sources : une partie des éléments ci-dessous y figure (sourcés), les autres non.
const SOURCES = [
  "Article L. 1234-9 du Code du travail : préavis de 2 mois. Majoration de 25 %. Indemnité de 3 864 €.",
  "Cass. soc., 22 avril 1980, n° 78-40.123 (arrêt Constant). Délai de 15 jours calendaires. Un tiers du salaire.",
  "Article 1240 du Code civil. 35 heures. Conseil d'État, 5 juil. 2019.",
];

const ELEMENTS = [
  // sourcés
  "l'article L. 1234-9 du Code du travail", "un préavis de 2 mois", "une majoration de 25 %", "une indemnité de 3 864 €",
  "Cass. soc., 22 avril 1980", "l'arrêt Constant", "15 jours calendaires", "un tiers du salaire", "l'article 1240 du Code civil",
  "35 heures", "Conseil d'État, 5 juil. 2019", "le pourvoi n° 78-40.123",
  // non sourcés
  "l'article L. 9999-1", "un préavis de 3 mois", "une majoration de 37 %", "une indemnité de 12 500 €", "Cass. soc., 12 mars 2020",
  "l'arrêt Dupont", "l'arrêt du 12 mars 2020", "vingt-cinq pour cent", "dix-huit mois de salaire", "la moitié du salaire",
  "1/4 de mois", "Ch. mixte, 24 févr. 2017", "CJUE, 6 nov. 2018", "l'article 700 du CPC", "10 jours, voire 20",
  "Cour d'appel de Paris, 3 mars 2021", "48 h", "deux ans", "le n° 18-12.345",
];
const WORDS = [
  "le salarié", "l'employeur", "soutient que", "la convention collective", "prévoit", "selon", "en l'espèce", "il convient de",
  "rappeler", "la jurisprudence", "retient", "sur ce point", "le contrat", "la lettre de licenciement", "dispose que", "toutefois",
  "à titre subsidiaire", "le conseil", "relève", "ainsi",
];
// Coupures d'élément entre deux paragraphes : « … de 3 » / « mois … ».
const SPLIT_PAIRS: Array<[string, string]> = [
  ["Le préavis est de 3", "mois selon la convention."],
  ["Un délai de 15", "jours calendaires s'applique."],
  ["Une indemnité de 3 864", "€ est due."],
  ["Voir l'arrêt du", "12 mars 2020 sur ce point."],
  ["Voir l'article L.", "1234-9 du Code du travail."],
  ["Selon Cass. soc.,", "12 mars 2020, la règle."],
  ["Voir l'arrêt", "Dupont sur ce point."],
  ["La majoration est de vingt-", "cinq pour cent."],
  ["Le délai est de deux", "mois au plus."],
  ["Il perçoit un tiers", "du salaire."],
  ["Voir l'arrêt Dupont", "12 mars 2020."],
  ["Soit 10 jours", "voire 20 selon le cas."],
  ["Ch. mixte, 24 févr. 2017", "CJUE, 6 nov. 2018 sur ce point."],
  ["Un délai de 15 jours", "calendaires s'applique."],
  ["Ainsi :", "- un préavis de 3 mois ;"],
];

const pick = <T,>(rand: () => number, xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

function sentence(rand: () => number): string {
  const parts: string[] = [];
  const n = 2 + Math.floor(rand() * 6);
  for (let i = 0; i < n; i++) parts.push(rand() < 0.35 ? pick(rand, ELEMENTS) : pick(rand, WORDS));
  const s = parts.join(rand() < 0.15 ? "\n" : " ");
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}${pick(rand, [".", ".", ".", " ;", " :", ","])}`;
}

function paragraphs(rand: () => number): string[] {
  const out: string[] = [];
  const n = 1 + Math.floor(rand() * 5);
  for (let i = 0; i < n; i++) {
    if (rand() < 0.3) {
      const [a, b] = pick(rand, SPLIT_PAIRS);
      out.push(a, b);
      continue;
    }
    const k = 1 + Math.floor(rand() * 3);
    const ss: string[] = [];
    for (let j = 0; j < k; j++) ss.push(sentence(rand));
    let p = ss.join(" ");
    if (rand() < 0.1) p = `${p} ${"le salarié soutient que ".repeat(30)}${pick(rand, ELEMENTS)} et la suite`;
    out.push(p);
  }
  return out;
}

/** Texte et découpage aux seuls `\n\n` (chaque chunk = un paragraphe avec sa frontière). */
function build(rand: () => number): { text: string; paras: string[] } {
  const ps = paragraphs(rand);
  const chunks = ps.map((p, i) => (i < ps.length - 1 ? `${p}${pick(rand, ["\n\n", "\n\n", "\n\n\n", "\n\n  "])}` : p));
  return { text: chunks.join(""), paras: chunks };
}

// Extraits renvoyés en cours de route par l'outil de lecture (A3) : sourcent des éléments du corpus.
const LATE = [
  "Préavis de 3 mois ; majoration de 37 %.",
  "Article L. 9999-1 du Code du travail. Cass. soc., 12 mars 2020.",
  "Indemnité de 12 500 € ; 48 h ; deux ans ; la moitié du salaire.",
];

function randomSplit(text: string, rand: () => number, paras: string[]): string[] {
  const r = rand();
  if (r < 0.15) return [text];
  if (r < 0.3) return paras;
  if (r < 0.45) return bySize(text, 1);
  const max = [2, 5, 12, 40][Math.floor(rand() * 4)]!;
  const out: string[] = [];
  for (let i = 0; i < text.length; ) {
    const n = 1 + Math.floor(rand() * max);
    out.push(text.slice(i, i + n));
    i += n;
  }
  return out;
}

interface Part {
  kind: Kind;
  id: string;
  text: string;
  pieces: string[];
}

/** Flux entrelacé + attendu par partie, calculé avec un index miroir mis à jour au même moment que le flux. */
function scenario(rand: () => number): { chunks: UIMessageChunk[]; want: Map<string, string>; parts: Part[] } {
  const parts: Part[] = [];
  const n = 1 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    const { text, paras } = build(rand);
    parts.push({ kind: rand() < 0.5 ? "text" : "reasoning", id: `p${i}`, text, pieces: randomSplit(text, rand, paras) });
  }
  const mirror = createCitationSources("", SOURCES);
  const want = new Map<string, string>();
  const chunks: UIMessageChunk[] = [];
  const cursor = parts.map(() => 0);
  const open = parts.map(() => false);
  let calls = 0;
  for (;;) {
    const live = parts.map((_, i) => i).filter((i) => cursor[i]! <= parts[i]!.pieces.length);
    if (live.length === 0) break;
    if (rand() < 0.04) {
      const id = `call${calls++}`;
      const input = { query: "recherche" };
      const output = { results: [{ snippet: pick(rand, LATE) }] };
      chunks.push(
        c({ type: "tool-input-start", toolCallId: id, toolName: "chercher_bibliotheque_juridique" }),
        c({ type: "tool-input-available", toolCallId: id, toolName: "chercher_bibliotheque_juridique", input }),
        c({ type: "tool-output-available", toolCallId: id, output }),
      );
      mirror.add(stripEcho(output, input, "chercher_bibliotheque_juridique"));
      continue;
    }
    const i = pick(rand, live);
    const p = parts[i]!;
    if (!open[i]) {
      chunks.push(c({ type: `${p.kind}-start`, id: p.id }));
      open[i] = true;
      continue;
    }
    if (cursor[i]! < p.pieces.length) {
      chunks.push(c({ type: `${p.kind}-delta`, id: p.id, delta: p.pieces[cursor[i]!]! }));
      cursor[i]! += 1;
      continue;
    }
    chunks.push(c({ type: `${p.kind}-end`, id: p.id }));
    want.set(p.id, maskCitations(p.text, mirror.index()).text);
    cursor[i] = p.pieces.length + 1;
  }
  chunks.push(c({ type: "finish" }));
  return { chunks, want, parts };
}

const CASES = 3000;
const SEED = 20261117;

describe("fuzz partie entière : chaque partie == maskCitations(texte, index de fin), pour tout découpage", () => {
  it(`${CASES} scénarios entrelacés (text + reasoning, sources en cours de partie)`, async () => {
    const rand = rng(SEED);
    let masked = 0;
    let lateSourced = 0;
    for (let k = 0; k < CASES; k++) {
      const { chunks, want, parts } = scenario(rand);
      const out = await runStream(chunks, { seedSources: SOURCES });
      for (const p of parts) {
        const got = out
          .filter((x) => x.type === `${p.kind}-delta` && (x as { id: string }).id === p.id)
          .map((x) => (x as { delta: string }).delta)
          .join("");
        const w = want.get(p.id)!;
        if (w !== p.text) masked++;
        if (w !== maskCitations(p.text, createCitationSources("", SOURCES).index()).text) lateSourced++;
        if (got !== w) expect({ k, id: p.id, text: p.text, got }).toEqual({ k, id: p.id, text: p.text, got: w });
      }
    }
    // Le corpus exerce bien le masquage et les sources arrivées en cours de partie.
    expect(masked).toBeGreaterThan(CASES / 4);
    expect(lateSourced).toBeGreaterThan(50);
  }, 600_000);
});
