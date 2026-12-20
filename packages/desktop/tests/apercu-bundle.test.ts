// Preuve que le simulateur de l'aperçu navigateur n'entre JAMAIS dans le bundle de production du renderer.
// Tourne à chaque `pnpm test` (une build Vite dans un dossier temporaire, quelques secondes) : jamais ignoré, la liste
// des ignorés autorisés (scripts/ci/allowed-skips.json) refuse un test sauté faute d'artefact de build.
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const RACINE = path.resolve(__dirname, "..");
// Marqueurs propres au simulateur (chaîne sentinelle exportée par simulateur.ts, fonctions et données fictives).
const MARQUEURS = [
  "PRAXIA-APERCU-SIMULATEUR-NE-DOIT-PAS-ETRE-EN-PRODUCTION",
  "amorcerApercu",
  "demarrerApercu",
  "serveur-local.apercu.invalid",
  "jeton-fictif-apercu",
  "méthode du pont non simulée",
];

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const p = path.join(dossier, n);
    return statSync(p).isDirectory() ? fichiers(p) : [p];
  });
}

describe("bundle de production du renderer", () => {
  it("ne contient aucun marqueur du simulateur, même avec VITE_PRAXIA_APERCU=1", () => {
    const sortie = mkdtempSync(path.join(tmpdir(), "praxia-apercu-build-"));
    try {
      execFileSync(path.join(RACINE, "node_modules/.bin/vite"), ["build", "--outDir", sortie, "--emptyOutDir", "--logLevel", "warn"], {
        cwd: RACINE,
        env: { ...process.env, NODE_ENV: "production", VITE_PRAXIA_APERCU: "1" },
        stdio: "pipe",
      });
      const js = fichiers(sortie).filter((f) => /\.(m?js|html)$/.test(f));
      expect(js.length).toBeGreaterThan(0);
      const trouves = js.flatMap((f) => {
        const contenu = readFileSync(f, "utf8");
        return MARQUEURS.filter((m) => contenu.includes(m)).map((m) => `${path.basename(f)} : ${m}`);
      });
      expect(trouves).toEqual([]);
      // Aucun morceau séparé « apercu » / « simulateur » n'a été émis non plus.
      expect(js.filter((f) => /apercu|simulateur|amorcage/i.test(path.basename(f)))).toEqual([]);
    } finally {
      rmSync(sortie, { recursive: true, force: true });
    }
  }, 600_000);
});
