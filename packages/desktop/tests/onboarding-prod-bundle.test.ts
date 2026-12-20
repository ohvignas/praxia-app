// Contrôle du bundle de production : « Passer » et « Plus tard » de l'accueil (raccourcis de développement) n'y
// figurent pas. Ces tests jouent le contrôle sur des bundles fictifs ; le vrai bundle (`dist/`, produit par
// `pnpm build:renderer`) se contrôle avec `node scripts/check-onboarding-prod-bundle.mjs`.
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { transformSync } from "esbuild";

import { countLegitPasser, inspectBundle } from "../scripts/check-onboarding-prod-bundle.mjs";

const SCRIPT = path.resolve(__dirname, "../scripts/check-onboarding-prod-bundle.mjs");

function bundle(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "praxia-onboarding-bundle-"));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

describe("inspectBundle", () => {
  it("aucun bundle : contrôle sauté, avec sa raison", () => {
    const r = inspectBundle(path.join(tmpdir(), "praxia-pas-de-bundle-ici"), { allowedPasser: 1 });
    expect(r.status).toBe("absent");
    expect(r.reason).toMatch(/build:renderer/);
  });

  it("dossier sans aucun fichier JavaScript : sauté aussi (jamais un faux « OK »)", () => {
    const r = inspectBundle(bundle({ "index.html": "<html></html>" }), { allowedPasser: 1 });
    expect(r.status).toBe("absent");
  });

  it("seul le « Passer » légitime (visite guidée) : OK", () => {
    const r = inspectBundle(bundle({ "assets/index-abc.js": 'x.jsx(B,{onClick:f,children:"Passer"});"Passer à Premium"' }), {
      allowedPasser: 1,
    });
    expect(r).toMatchObject({ status: "ok", findings: [] });
  });

  it("un « Passer » de plus que les sources légitimes : fuite", () => {
    const r = inspectBundle(bundle({ "assets/index-abc.js": 'children:"Passer"});y({children:"Passer"})' }), {
      allowedPasser: 1,
    });
    expect(r.status).toBe("leak");
    expect(r.findings.join("\n")).toMatch(/« Passer » : 2 .* 1 attendu/);
  });

  it("data-testid des raccourcis ou « Plus tard » : fuite", () => {
    for (const leak of ['"data-testid":"onboarding-skip"', '"data-testid":"onboarding-later"', 'children:"Plus tard"']) {
      const r = inspectBundle(bundle({ "assets/a.js": leak }), { allowedPasser: 0 });
      expect(r.status, leak).toBe("leak");
    }
  });
});

describe("countLegitPasser", () => {
  it("compte les « Passer » des sources de production, hors accueil, aperçu et tests", () => {
    const dir = bundle({
      "components/tour/GuidedTour.tsx": "<Button>\n  Passer\n</Button>",
      "routes/settings/BillingSection.tsx": "<Button>Passer à Premium</Button>",
      "components/onboarding/OnboardingWizard.tsx": "<Button>Passer</Button>",
      "components/onboarding/steps/AccountStep.tsx": '"Passer"',
      "apercu/pilote-accueil.ts": 'bouton(doc, "Passer")',
      "components/tour/__tests__/GuidedTour.test.tsx": 'getByText("Passer")',
      "components/x/Y.test.tsx": 'getByText("Passer")',
    });
    expect(countLegitPasser(dir)).toBe(1);
  });
});

describe("ligne de commande", () => {
  it("sans bundle : sort en 3 et écrit « SAUTÉ » avec la raison", () => {
    let code = 0;
    let out = "";
    try {
      execFileSync(process.execPath, [SCRIPT, path.join(tmpdir(), "praxia-pas-de-bundle-ici")], { stdio: "pipe" });
    } catch (e) {
      const err = e as { status: number; stdout: Buffer };
      code = err.status;
      out = err.stdout.toString();
    }
    expect(code).toBe(3);
    expect(out).toMatch(/SAUTÉ/);
  });

  it("bundle propre : sort en 0", () => {
    const dir = bundle({ "assets/a.js": 'children:"Passer"' });
    const out = execFileSync(process.execPath, [SCRIPT, dir], { stdio: "pipe" }).toString();
    expect(out).toMatch(/^OK/m);
  });
});

// Même élimination que la build de production (esbuild, `import.meta.env.DEV` remplacé par `false`, minification),
// appliquée aux fichiers de l'accueil : les raccourcis doivent disparaître du code compilé, pas seulement être cachés.
describe("fichiers de l'accueil compilés comme en production", () => {
  const fichiers = ["renderer/components/onboarding/OnboardingWizard.tsx", "renderer/components/onboarding/steps/AccountStep.tsx"];
  for (const fichier of fichiers) {
    it(`${path.basename(fichier)} : ni « Passer », ni « Plus tard », ni leurs data-testid`, () => {
      const { code } = transformSync(readFileSync(path.resolve(__dirname, "..", fichier), "utf8"), {
        loader: "tsx",
        jsx: "automatic",
        format: "esm",
        minify: true,
        define: { "import.meta.env.DEV": "false" },
      });
      expect(code).not.toMatch(/["'`]Passer["'`]/);
      expect(code).not.toMatch(/["'`]Plus tard["'`]/);
      expect(code).not.toMatch(/onboarding-skip|onboarding-later/);
      // Garde-fou du test lui-même : le code compilé contient bien l'accueil (un fichier vide passerait tout).
      expect(code).toMatch(/Suivant|Connecter et activer/);
    });
  }
});
