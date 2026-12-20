// Script `apercu` (aperçu de l'interface dans un navigateur, port 5193) : le serveur Vite y tourne avec
// PRAXIA_VITE_FS_STRICT=1, pour que `/@fs/` ne serve que packages/desktop et ses dépendances (cf. vite.config.ts et
// tests/vite-fs-strict.test.ts), jamais un fichier quelconque du Mac.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const pkg = JSON.parse(readFileSync(path.join(__dirname, "..", "package.json"), "utf8")) as { scripts: Record<string, string> };

describe("script apercu", () => {
  it("pose PRAXIA_VITE_FS_STRICT=1 avant de lancer vite, sur la boucle locale seulement", () => {
    const script = pkg.scripts.apercu ?? "";
    const vite = script.indexOf(" vite ");
    expect(vite).toBeGreaterThan(0);
    expect(script.slice(0, vite).split(/\s+/)).toContain("PRAXIA_VITE_FS_STRICT=1");
    expect(script.slice(0, vite).split(/\s+/)).toContain("VITE_PRAXIA_APERCU=1");
    expect(script).toContain("--host 127.0.0.1");
    expect(script).toContain("--strictPort");
  });
});
