#!/usr/bin/env node
// Contrôle du bundle de production du renderer : les raccourcis de développement de l'accueil (« Passer »,
// « Plus tard » et leurs data-testid) n'y figurent pas. Ne construit rien : lit un bundle déjà produit.
//
// Usage : node scripts/check-onboarding-prod-bundle.mjs [dossier du bundle]   (défaut : dist/ du paquet desktop)
// Codes de sortie : 0 = OK, 1 = fuite trouvée, 3 = SAUTÉ (aucun bundle à contrôler : lancer `pnpm build:renderer`).
// Seul 0 est un succès : l'étape `bundle` de scripts/ci/run-suite.sh construit le renderer puis échoue sur 1 comme sur 3.
//
// « Passer » est aussi un libellé légitime hors de l'accueil (visite guidée) : le bundle peut en contenir autant que
// les sources de production hors accueil, aperçu et tests, jamais un de plus.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = resolve(here, "..");

/** Marqueurs interdits sans exception (data-testid des raccourcis, libellé « Plus tard »). */
const FORBIDDEN = [
  { label: "data-testid onboarding-skip", pattern: /onboarding-skip/g },
  { label: "data-testid onboarding-later", pattern: /onboarding-later/g },
  { label: "« Plus tard »", pattern: /["'`]Plus tard["'`]/g },
];
/** Libellé « Passer » seul, tel qu'il sort du compilateur JSX (`children:"Passer"`). */
const PASSER_IN_BUNDLE = /["'`]Passer["'`]/g;
/** « Passer » seul dans une source : texte JSX (`>Passer<`) ou chaîne littérale. */
const PASSER_IN_SOURCE = />\s*Passer\s*<|["'`]Passer["'`]/g;

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const count = (text, pattern) => (text.match(pattern) ?? []).length;

/** Nombre de « Passer » légitimes : sources de production du renderer, hors accueil, aperçu et tests. */
export function countLegitPasser(rendererDir) {
  return walk(rendererDir)
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .filter((f) => {
      const rel = relative(rendererDir, f).split(sep).join("/");
      return !/(^|\/)(__tests__|apercu)\//.test(rel) && !rel.startsWith("components/onboarding/") && !/\.test\.tsx?$/.test(rel);
    })
    .reduce((n, f) => n + count(readFileSync(f, "utf8"), PASSER_IN_SOURCE), 0);
}

/**
 * Inspecte un bundle déjà construit. `absent` : rien à contrôler (jamais compté comme un succès), avec la raison.
 * @param {string} distDir
 * @param {{ allowedPasser: number }} options
 */
export function inspectBundle(distDir, { allowedPasser }) {
  const reason = `aucun bundle JavaScript dans ${distDir} : construire le renderer d'abord (pnpm --filter @praxia/desktop build:renderer)`;
  if (!existsSync(distDir) || !statSync(distDir).isDirectory()) return { status: "absent", reason, findings: [], files: 0 };
  const files = walk(distDir).filter((f) => /\.(m?js|html)$/.test(f));
  if (!files.some((f) => /\.m?js$/.test(f))) return { status: "absent", reason, findings: [], files: 0 };

  const findings = [];
  let passer = 0;
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const { label, pattern } of FORBIDDEN) {
      const n = count(text, pattern);
      if (n > 0) findings.push(`${relative(distDir, f)} : ${label} (${n})`);
    }
    passer += count(text, PASSER_IN_BUNDLE);
  }
  if (passer > allowedPasser) {
    findings.push(`« Passer » : ${passer} dans le bundle, ${allowedPasser} attendu (sources de production hors accueil)`);
  }
  return { status: findings.length > 0 ? "leak" : "ok", reason: null, findings, files: files.length };
}

function main(argv) {
  const distDir = resolve(argv[0] ?? join(PACKAGE_ROOT, "dist"));
  const allowedPasser = countLegitPasser(join(PACKAGE_ROOT, "renderer"));
  const result = inspectBundle(distDir, { allowedPasser });
  if (result.status === "absent") {
    process.stdout.write(`SAUTÉ : ${result.reason}\n`);
    return 3;
  }
  if (result.status === "leak") {
    process.stdout.write(`ÉCHEC : raccourcis de l'accueil présents dans le bundle de production (${distDir})\n`);
    for (const f of result.findings) process.stdout.write(`  - ${f}\n`);
    return 1;
  }
  process.stdout.write(
    `OK : ${result.files} fichiers lus dans ${distDir}, ni « Plus tard » ni data-testid des raccourcis, « Passer » ≤ ${allowedPasser} (visite guidée)\n`,
  );
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
