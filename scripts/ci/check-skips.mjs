#!/usr/bin/env node
// Garde-fou des tests ignorés. Lancé par scripts/ci/run-suite.sh après l'étape `test`.
//
// Tout paquet qui déclare la dépendance `vitest` (dependencies ou devDependencies) et un script `test` écrit un
// rapport JSON (`.vitest-report.json`, demandé par run-suite.sh avec `--reporter=json --outputFile.json=…`), quel que
// soit le texte du script (`pnpm run t2` compris). Ce script compte, par fichier de test, les tests ignorés (skip,
// todo) et les compare à scripts/ci/allowed-skips.json :
//   - un test ignoré qui n'y figure pas, ou plus de tests ignorés que `max`, fait échouer la suite ;
//   - un fichier listé qui a disparu fait échouer aussi ;
//   - `--strict` (demandé par le vérificateur, jamais par la branche testée) : un `max` plus haut que le nombre réel
//     d'ignorés, ou une entrée sans aucun ignoré, font échouer : la liste ne peut que rétrécir. Hors strict (un Mac qui
//     a le binaire Electron ou le modèle GLiNER joue plus de tests que le vérificateur) ce n'est qu'un avertissement
//     sur stderr ; tout le reste échoue dans les deux modes ;
//   - un paquet vitest sans rapport, un rapport vide ({}, testResults vide) ou sans aucun test exécuté échoue
//     (sinon il suffirait de ne rien rapporter) ;
//   - `--exclude <nom>` (répétable) dispense un paquet de rapport : seuls ceux que run-suite.sh écarte de turbo
//     (`--filter=!@praxia/shared`) ; l'exclusion est donnée explicitement, jamais devinée ;
//   - `--base <liste.json>` : la liste de référence (celle de `main`). Toute entrée ajoutée, ou tout `max` relevé, par
//     rapport à elle est refusé ; la sortie dit « liste blanche modifiée : +N entrées » (entrées nouvelles) puis, sur
//     une ligne à part, « plafonds relevés : N ». Si l'arbre a des entrées nouvelles ET lui manque des entrées que
//     la référence contient, la branche est sans doute en retard sur main : « branche en retard sur main : rebasez ».
//
// Usage : node check-skips.mjs [--strict] [--root <dépôt>] [--allowed <liste.json>] [--base <liste.json>] [--exclude <paquet>]…
// Code de sortie : 0 si tout est conforme, 1 sinon, 2 pour un usage invalide.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const REPORT_NAME = ".vitest-report.json";
const NOT_RUN = new Set(["skipped", "pending", "todo", "disabled"]);

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function loadAllowed(path, errors) {
  let list;
  try {
    list = readJson(path);
  } catch (error) {
    errors.push(`cannot read ${path}: ${error.message}`);
    return new Map();
  }
  const byFile = new Map();
  for (const [i, e] of (Array.isArray(list?.skips) ? list.skips : []).entries()) {
    const ok =
      e &&
      typeof e.file === "string" &&
      e.file !== "" &&
      Number.isInteger(e.max) &&
      e.max > 0 &&
      typeof e.condition === "string" &&
      e.condition.trim() !== "" &&
      typeof e.reason === "string" &&
      e.reason.trim() !== "";
    if (!ok) {
      errors.push(`invalid entry #${i} in the list (needs file, integer max > 0, condition, reason): ${JSON.stringify(e)}`);
      continue;
    }
    if (byFile.has(e.file)) errors.push(`${e.file} is listed twice`);
    byFile.set(e.file, e);
  }
  if (!Array.isArray(list?.skips)) errors.push(`${path} has no "skips" array`);
  return byFile;
}

// Écarts de `allowed` par rapport à `base` : entrées nouvelles, plafonds relevés, entrées de `base` absentes.
function additions(allowed, base) {
  const added = [];
  const raised = [];
  const missing = [];
  for (const [file, e] of allowed) {
    const b = base.get(file);
    if (!b) added.push(`${file}: new entry, not in the base list (max ${e.max}, ${e.condition})`);
    else if (e.max > b.max) raised.push(`${file}: max ${b.max} -> ${e.max}, raised against the base list`);
  }
  for (const file of base.keys()) if (!allowed.has(file)) missing.push(file);
  return { added, raised, missing };
}

export function checkSkips({ root, allowedPath, basePath, exclude = [], strict = false }) {
  const errors = [];
  const warnings = [];
  const allowed = loadAllowed(allowedPath, errors);
  const headlines = [];
  if (basePath) {
    const baseErrors = [];
    const base = loadAllowed(basePath, baseErrors);
    if (baseErrors.length > 0) errors.push(...baseErrors.map((e) => `base list: ${e}`));
    else {
      const { added, raised, missing } = additions(allowed, base);
      if (added.length > 0 && missing.length > 0) {
        // Entrées nouvelles ET entrées de main absentes : l'arbre n'a pas la liste actuelle de main (branche périmée),
        // ou ajoute et retire à la fois. Les deux listes seules ne les distinguent pas : on dit de rebaser.
        headlines.push(
          `branche en retard sur main : rebasez (la liste de main a ${missing.length} entrée(s) que l'arbre n'a plus, l'arbre en a ${added.length} que main n'a pas)`,
        );
        errors.push(...missing.map((f) => `${f}: in main's list but not in this tree's list (branch behind main?)`));
      } else if (added.length > 0) {
        headlines.push(`liste blanche modifiée : +${added.length} entrées`);
      }
      if (raised.length > 0) headlines.push(`plafonds relevés : ${raised.length}`);
      errors.push(...added, ...raised);
    }
  }
  const skippedByFile = new Map();
  let reports = 0;

  const packagesDir = join(root, "packages");
  const packages = existsSync(packagesDir) ? readdirSync(packagesDir, { withFileTypes: true }).filter((d) => d.isDirectory()) : [];
  for (const dir of packages.map((d) => d.name).sort()) {
    const pkgJson = join(packagesDir, dir, "package.json");
    if (!existsSync(pkgJson)) continue;
    let manifest = {};
    try {
      manifest = readJson(pkgJson);
    } catch {
      /* package.json illisible : le reste de la suite échoue déjà */
    }
    const hasVitest = Boolean(manifest.dependencies?.vitest || manifest.devDependencies?.vitest);
    const hasTestScript = typeof manifest.scripts?.test === "string" && manifest.scripts.test.trim() !== "";
    if (!hasVitest || !hasTestScript) continue;
    if (exclude.includes(manifest.name)) continue;
    const reportPath = join(packagesDir, dir, REPORT_NAME);
    if (!existsSync(reportPath)) {
      errors.push(`no vitest report for packages/${dir} (expected ${REPORT_NAME}): its skipped tests cannot be checked`);
      continue;
    }
    reports += 1;
    let report;
    try {
      report = readJson(reportPath);
    } catch (error) {
      errors.push(`unreadable vitest report for packages/${dir}: ${error.message}`);
      continue;
    }
    const results = Array.isArray(report?.testResults) ? report.testResults : [];
    if (results.length === 0) {
      errors.push(`packages/${dir}: the vitest report has no test results (empty report: no test file was collected)`);
      continue;
    }
    let executed = 0;
    for (const file of results) {
      for (const test of file.assertionResults ?? []) {
        if (!NOT_RUN.has(test.status)) {
          executed += 1;
          continue;
        }
        const key = relative(root, file.name).split(sep).join("/");
        if (!skippedByFile.has(key)) skippedByFile.set(key, []);
        skippedByFile.get(key).push(test.fullName ?? test.title ?? "(unnamed)");
      }
    }
    if (executed === 0) errors.push(`packages/${dir}: no test ran (every test skipped, or no test file could be collected)`);
  }

  for (const [file, names] of [...skippedByFile].sort(([a], [b]) => a.localeCompare(b))) {
    const entry = allowed.get(file);
    if (!entry) {
      errors.push(`${file}: ${names.length} skipped test(s) not in scripts/ci/allowed-skips.json:\n    - ${names.join("\n    - ")}`);
    } else if (names.length > entry.max) {
      errors.push(`${file}: ${names.length} skipped, the list allows ${entry.max} (${entry.condition}):\n    - ${names.join("\n    - ")}`);
    }
  }
  // La liste ne peut que rétrécir : un plafond doit égaler le nombre réel d'ignorés.
  for (const [file, entry] of allowed) {
    if (!existsSync(join(root, file))) {
      errors.push(`${file}: stale entry, the file no longer exists: remove the entry from scripts/ci/allowed-skips.json`);
      continue;
    }
    const n = skippedByFile.get(file)?.length ?? 0;
    if (n === 0) {
      (strict ? errors : warnings).push(`${file}: no skipped test (or the file was never reported) but the list allows ${entry.max}: remove the entry from scripts/ci/allowed-skips.json`);
    } else if (n < entry.max) {
      (strict ? errors : warnings).push(`${file}: only ${n} skipped but the list allows ${entry.max}: lower max to ${n} in scripts/ci/allowed-skips.json`);
    }
  }

  const lines = [`check-skips: ${reports} vitest report(s), ${[...skippedByFile.values()].reduce((n, v) => n + v.length, 0)} skipped test(s) in ${skippedByFile.size} file(s)`];
  for (const [file, names] of [...skippedByFile].sort(([a], [b]) => a.localeCompare(b))) {
    const entry = allowed.get(file);
    if (entry && names.length <= entry.max) lines.push(`  allowed ${names.length}/${entry.max}  ${file}  (${entry.condition})`);
  }
  return { errors, warnings, summary: lines.join("\n"), headlines };
}

function main(argv) {
  const here = dirname(fileURLToPath(import.meta.url));
  let root = resolve(here, "..", "..");
  let allowedPath = join(here, "allowed-skips.json");
  let basePath;
  const exclude = [];
  let strict = false;
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--strict") {
      strict = true;
      i -= 1; // drapeau sans valeur : la boucle avance de 2
    } else if (argv[i] === "--root" && argv[i + 1]) root = resolve(argv[i + 1]);
    else if (argv[i] === "--allowed" && argv[i + 1]) allowedPath = resolve(argv[i + 1]);
    else if (argv[i] === "--base" && argv[i + 1]) basePath = resolve(argv[i + 1]);
    else if (argv[i] === "--exclude" && argv[i + 1]) exclude.push(argv[i + 1]);
    else {
      console.error("usage: check-skips.mjs [--strict] [--root <repo>] [--allowed <list.json>] [--base <list.json>] [--exclude <package>]…");
      return 2;
    }
  }
  const { errors, warnings, summary, headlines } = checkSkips({ root, allowedPath, basePath, exclude, strict });
  for (const h of headlines) console.log(h);
  console.log(summary);
  for (const w of warnings) console.error(`check-skips: warning: ${w} (not enforced outside --strict: this machine plays more tests than the verifier)`);
  if (errors.length > 0) {
    for (const e of errors) console.error(`check-skips: ${e}`);
    console.error(`check-skips: FAILED (${errors.length} problem(s)). Fix the test, or declare the skip with its reason in scripts/ci/allowed-skips.json.`);
    return 1;
  }
  console.log("check-skips: OK");
  return 0;
}

// Garde « lancé en direct » : les DEUX côtés passent par realpath. Sans cela, un chemin absolu qui traverse un lien
// symbolique (/tmp, /var sur Mac) ne ressemble pas à import.meta.url (déjà résolu par Node) : le script sortait 0 sans
// rien vérifier. Si un realpath échoue, repli sur la comparaison simple des chemins.
const real = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) process.exitCode = main(process.argv.slice(2));
