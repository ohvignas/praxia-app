// Contraste : un libellé en text-success / text-warning sur fond clair passe sous 4,5:1. Dans l'accueil, la teinte
// sémantique ne va que sur les icônes (svg lucide) ; le texte reste en text-foreground (ou muted).
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const DIR = join(__dirname, "..");
const SOURCES = [
  ...readdirSync(DIR).filter((f) => f.endsWith(".tsx")),
  ...readdirSync(join(DIR, "steps")).filter((f) => f.endsWith(".tsx")).map((f) => `steps/${f}`),
];

describe("accueil : teinte sémantique sur les icônes seulement", () => {
  it.each(SOURCES)("%s : aucun élément de texte en text-success / text-warning", (fichier) => {
    const src = readFileSync(join(DIR, fichier), "utf8");
    const fautifs = [...src.matchAll(/<(p|span|div|label|li|h[1-6])\b[^>]*className="[^"]*\btext-(success|warning)\b[^"]*"/g)].map((m) =>
      m[0].slice(0, 90),
    );
    expect(fautifs).toEqual([]);
  });
});
