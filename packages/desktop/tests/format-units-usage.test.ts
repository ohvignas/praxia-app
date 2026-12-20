import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Tailles et pourcentages : un seul format (electron/format-units.ts), appelé partout. Ce test refuse les
 * formateurs locaux et les conversions à la main (« .toFixed(1)} Go », « .replace(".", ",") », « {x} % »).
 */
const DESKTOP = resolve(__dirname, "..");
const SCANNED = ["electron", "renderer"];

const RULES: { name: string; pattern: RegExp }[] = [
  { name: "formateur local de taille", pattern: /function\s+(formatBytes|formatGb|formatGo|formatStorageBytes|humanSize)\b/ },
  { name: "taille écrite à la main", pattern: /toFixed\(\d\)(\.replace\([^)]*\))?\}?\s*(o|Ko|Mo|Go|To)\b/ },
  { name: "unité accolée à une valeur", pattern: /\}\s?(Ko|Mo|Go|To)\b/ },
  { name: "virgule décimale à la main", pattern: /\.replace\("\.",\s*","\)/ },
  { name: "pourcentage écrit à la main", pattern: /\}(\s|\\u00a0|\u00a0)%/ },
  { name: "libellé de taille en dur", pattern: /sizeLabel:\s*["'`]/ },
  { name: "taille approximative en dur", pattern: /≈\s*\d+(,\d+)?\s?(Ko|Mo|Go|To)\b/ },
];

/** Exceptions justifiées, fichier par fichier. */
const ALLOWED: Record<string, { rule: string; why: string }[]> = {
  "electron/format-units.ts": [
    { rule: "formateur local de taille", why: "le format lui-même" },
    { rule: "virgule décimale à la main", why: "le format lui-même" },
  ],
  "renderer/lib/fees.ts": [
    { rule: "virgule décimale à la main", why: "valeurs de champs de saisie (euros, taux), pas un affichage d'unité" },
  ],
};

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" || name === "node_modules" ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts") ? [path] : [];
  });
}

/**
 * Lignes du fichier, commentaires blanchis (ligne, fin de ligne, bloc) : ils ne s'affichent jamais. Lecture
 * caractère par caractère : « // » dans une chaîne n'est pas un commentaire, et une ligne de code qui commence par
 * « * » (suite d'une expression) reste lue. Les gabarits `…${…}…` sont suivis, imbrication comprise.
 */
function codeLines(source: string): string[] {
  let out = "";
  // Pile des contextes : "code" (dont l'intérieur d'un ${…}), ou une chaîne en cours.
  const stack: Array<"code" | "'" | "\"" | "`"> = ["code"];
  const braces: number[] = [0];
  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    const next = source[i + 1];
    const top = stack[stack.length - 1]!;
    if (top === "code") {
      if (c === "/" && next === "/") {
        while (i < source.length && source[i] !== "\n") i++;
        continue;
      }
      if (c === "/" && next === "*") {
        i += 2;
        while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
          if (source[i] === "\n") out += "\n";
          i++;
        }
        i += 2;
        continue;
      }
      if (c === "'" || c === "\"" || c === "`") {
        stack.push(c);
      } else if (c === "{") {
        braces[braces.length - 1]! += 1;
      } else if (c === "}") {
        if (braces[braces.length - 1] === 0 && stack.length > 1) {
          stack.pop();
          braces.pop();
        } else {
          braces[braces.length - 1]! -= 1;
        }
      }
      out += c;
      i++;
      continue;
    }
    // Dans une chaîne : tout est gardé ; échappement, fin de chaîne, ou entrée dans un ${…} de gabarit.
    out += c;
    if (c === "\\") {
      if (next !== undefined) out += next;
      i += 2;
      continue;
    }
    if (c === top) stack.pop();
    else if (top === "`" && c === "$" && next === "{") {
      out += next;
      i += 2;
      stack.push("code");
      braces.push(0);
      continue;
    } else if (c === "\n" && top !== "`") stack.pop(); // chaîne simple non fermée : on ne la suit pas plus loin
    i++;
  }
  return out.split("\n");
}

const FILES = SCANNED.flatMap((dir) => sourceFiles(join(DESKTOP, dir))).map((p) => relative(DESKTOP, p));

describe("formats de taille et de pourcentage", () => {
  it("parcourt bien le processus principal et les écrans", () => {
    expect(FILES).toContain("electron/uninstall-plan.ts");
    expect(FILES).toContain("renderer/routes/settings/StorageSection.tsx");
  });

  it.each(FILES)("%s passe par formatBytes / formatPercent", (file) => {
    const allowed = new Set((ALLOWED[file] ?? []).map((a) => a.rule));
    const source = readFileSync(join(DESKTOP, file), "utf8");
    const raw = source.split("\n");
    const offending = codeLines(source).flatMap((code, i) =>
      RULES.filter((r) => !allowed.has(r.name) && r.pattern.test(code)).map((r) => `${i + 1}: ${r.name} — ${raw[i]?.trim() ?? ""}`),
    );
    expect(offending).toEqual([]);
  });
});

describe("le test d'usage attrape les cas relevés en relecture", () => {
  const hit = (line: string) => RULES.filter((r) => r.pattern.test(line)).map((r) => r.name);
  it("pourcentage avec espace insécable écrite à la main, libellé et approximation en dur", () => {
    expect(hit("{`${state.percent ?? 0}\\u00a0%`}")).toContain("pourcentage écrit à la main");
    expect(hit("{`${Math.round(scale * 100)}\u00a0%`}")).toContain("pourcentage écrit à la main");
    expect(hit('      sizeLabel: "2,7 Go",')).toContain("libellé de taille en dur");
    expect(hit("(bibliothèque juridique ≈ 4 Go + modèle IA ≈ 8 Go)")).toContain("taille approximative en dur");
  });
  const offendingIn = (source: string) => codeLines(source).flatMap((line) => hit(line));
  it("une ligne de code qui commence par « * » (suite d'une expression) est lue", () => {
    expect(offendingIn("const t = `${value\n  * 100}\u00a0%`;")).toContain("pourcentage écrit à la main");
  });
  it("« // » dans une chaîne ne cache pas la suite de la ligne", () => {
    expect(offendingIn("const t = \"Taille // \" + `${n}\u00a0%`;")).toContain("pourcentage écrit à la main");
    expect(offendingIn("const u = \"https://exemple.fr\"; const t = `${n}\u00a0%`;")).toContain("pourcentage écrit à la main");
  });
  it("les commentaires ne comptent pas : ligne, fin de ligne, bloc sur une ou plusieurs lignes", () => {
    expect(offendingIn("/**\n * ≈ 4 Go\n */\nconst a = 1; // ≈ 8 Go\n/* ≈ 2 Go */ const b = 2;")).toEqual([]);
  });
  it("ne prend pas une mémoire vive décrite en texte pour une taille", () => {
    expect(hit("Mac de 8 à 15 Go.")).toEqual([]);
  });
});

describe("espace requis et libre : arrondis dirigés", () => {
  it("chaque message « requis / libres » arrondit le requis au-dessus et le libre au-dessous", () => {
    for (const file of ["electron/legal-pack-manager.ts", "electron/legal-pack-migrate.ts"]) {
      const lines = readFileSync(join(DESKTOP, file), "utf8").split("\n").filter((l) => /requis|libres/.test(l) && l.includes("formatBytes("));
      expect(lines.length, file).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line, `${file} : ${line.trim()}`).not.toMatch(/formatBytes\((free|requiredBytes|dbBytes)\)/);
      }
    }
  });
});
