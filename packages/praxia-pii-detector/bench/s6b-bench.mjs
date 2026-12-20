// Banc S6b — mesure la stratégie S6b telle qu'intégrée au détecteur (chemin
// strict de `detect()`), contre S0 (GLiNER seul, chemin non strict), avec le
// vrai modèle. Même métrique que le banc E3 (exp/name-detection-e3) : un nom
// est trouvé si chaque lettre de ses mots capitalisés est couverte par un
// person_name ; une phrase négative avec au moins un person_name est un FP.
//
// Lourd (modèle fp32 chargé, ~600 phrases) : non lancé en CI.
//
//   pnpm --filter @praxia/pii-detector build
//   PRAXIA_GLINER_MODEL_DIR=/chemin/gliner_multi_pii-v1 \
//   PRAXIA_PII_SURNAMES_PATH=/chemin/noms-top5000.txt \
//     pnpm --filter @praxia/pii-detector bench \
//       --e3-data /chemin/bench/data --bias /chemin/e3-bias-set.json [--json sortie.json]
//
// `--e3-data` : dossier avec e3-positives.json et e3-negatives.json ({ items: [...] }).
// `--bias` : jeu de biais ({ positives: [...], negatives: [...] }). Les deux sont optionnels,
// au moins un est requis. Les données ne sont pas dans le dépôt.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { detect, GlinerDetectorImpl, setGlinerDetector } from "../dist/index.js";

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1];
};
const MODEL_DIR = process.env["PRAXIA_GLINER_MODEL_DIR"]?.trim();
const e3Dir = arg("--e3-data");
const biasPath = arg("--bias");
const jsonOut = arg("--json");
if (!MODEL_DIR) {
  console.error("PRAXIA_GLINER_MODEL_DIR non défini");
  process.exit(2);
}
if (!e3Dir && !biasPath) {
  console.error("usage : --e3-data <dossier> et/ou --bias <fichier.json>");
  process.exit(2);
}
if (!process.env["PRAXIA_PII_SURNAMES_PATH"]?.trim()) {
  console.error("attention : PRAXIA_PII_SURNAMES_PATH non défini, S6b tourne sans la règle liste");
}

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const sets = [];
if (e3Dir) {
  sets.push({
    name: "E3",
    pos: readJson(join(e3Dir, "e3-positives.json")).items,
    neg: readJson(join(e3Dir, "e3-negatives.json")).items,
  });
}
if (biasPath) {
  const b = readJson(biasPath);
  sets.push({ name: "Biais", pos: b.positives, neg: b.negatives });
}

// Vrai modèle, une passe GLiNER par texte et par seuil (S0 et S6b partagent la sortie).
const impl = new GlinerDetectorImpl({ modelDir: MODEL_DIR });
const t0 = performance.now();
await impl.initialize();
console.error(`modèle chargé en ${((performance.now() - t0) / 1000).toFixed(1)} s`);
const cache = new Map();
setGlinerDetector({
  detect(text, threshold) {
    const k = `${threshold}\u0000${text}`;
    if (!cache.has(k)) cache.set(k, impl.detect(text, threshold));
    return cache.get(k);
  },
});

// eslint-disable-next-line security/detect-unsafe-regex -- même motif que src/name-rules.ts : chaque répétition consomme un séparateur
const TOKEN_RE = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
const OPTS = { glinerTimeoutMs: 120_000 };
const persons = async (text, strict) =>
  (await detect(text, strict ? { ...OPTS, requireGliner: true } : OPTS)).entities.filter(
    (e) => e.type === "person_name",
  );

/** Nom couvert : chaque lettre de chaque mot capitalisé du nom (positions de `gold`) est dans un person_name. */
function covered(gold, name, spans) {
  const at = gold.indexOf(name);
  if (at < 0) throw new Error(`nom absent du texte : ${name}`);
  for (const m of name.matchAll(TOKEN_RE)) {
    if (!/\p{Lu}/u.test(m[0])) continue;
    for (let i = at + m.index; i < at + m.index + m[0].length; i++) {
      if (!spans.some((s) => s.start <= i && i < s.end)) return false;
    }
  }
  return true;
}

async function evaluate(pos, neg, strict, lower = false) {
  let ent = 0;
  let ok = 0;
  const fn = [];
  for (const it of pos) {
    const text = lower ? it.text.toLowerCase() : it.text;
    if (text.length !== it.text.length) throw new Error("minuscules : longueur changée");
    const spans = await persons(text, strict);
    for (const n of it.names) {
      ent++;
      if (covered(it.text, n, spans)) ok++;
      else fn.push(`« ${n} » — ${text}`);
    }
  }
  let fpSent = 0;
  const fp = [];
  for (const it of neg) {
    const spans = await persons(it.text, strict);
    if (spans.length) {
      fpSent++;
      fp.push(`${spans.map((s) => s.value).join(", ")} — ${it.text}`);
    }
  }
  return { recall: ent ? ok / ent : 0, found: ok, entities: ent, fpRate: neg.length ? fpSent / neg.length : 0, fpSent, negatives: neg.length, fn, fp };
}

const pct = (x) => `${(x * 100).toFixed(1)} %`;
const results = {};
console.log("| Jeu | Stratégie | Rappel entités | Phrases négatives avec FP |");
console.log("|---|---|---|---|");
for (const s of sets) {
  for (const [label, strict, lower] of [
    ["S0 (non strict)", false, false],
    ["S6b (strict)", true, false],
    ["S0 [minuscules]", false, true],
    ["S6b [minuscules]", true, true],
  ]) {
    const r = await evaluate(s.pos, lower ? [] : s.neg, strict, lower);
    results[`${s.name} — ${label}`] = r;
    const fpCell = lower ? "—" : `${pct(r.fpRate)} (${r.fpSent}/${r.negatives})`;
    console.log(`| ${s.name} | ${label} | ${pct(r.recall)} (${r.found}/${r.entities}) | ${fpCell} |`);
  }
}
for (const [name, r] of Object.entries(results)) {
  if (!name.includes("S6b")) continue;
  console.log(`\n### ${name}\nFN (${r.fn.length}) : ${r.fn.slice(0, 15).join(" ; ")}`);
  if (r.fp.length) console.log(`FP (${r.fp.length}) : ${r.fp.slice(0, 15).join(" ; ")}`);
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(results, null, 1));
