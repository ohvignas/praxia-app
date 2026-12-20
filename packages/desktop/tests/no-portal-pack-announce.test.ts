// L'app ne lit jamais l'annonce du pack local publiée par le portail (`legalPacks` de `/api/config`) :
// la version et la date servies viennent de `/health` du serveur juridique. Ce test verrouille cet état.
// Le mot-limite exclut `legalPacksRoot` (legal-pack-repository-config.ts).
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const packages = path.join(__dirname, "..", "..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "__tests__" || name === "node_modules") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(name)) out.push(full);
  }
  return out;
}

describe("aucune lecture de l'annonce du pack par le portail", () => {
  it("aucun code de l'app ni du backend ne lit le champ legalPacks de /api/config", () => {
    const roots = [
      path.join(packages, "desktop", "electron"),
      path.join(packages, "desktop", "renderer"),
      path.join(packages, "server", "src"),
    ];
    const offenders = roots
      .flatMap(sourceFiles)
      .filter((file) => /\blegalPacks\b/.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(packages, file));
    expect(offenders).toEqual([]);
  });
});
