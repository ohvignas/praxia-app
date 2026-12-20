import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { formatPieceCount } from "@/lib/format-piece-count";

const ROOT = resolve(__dirname, "..");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "__tests__" || name === "node_modules") return [];
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return full.endsWith(".tsx") ? [full] : [];
  });
}

// Fichiers .ts qui portent des libellés affichés (menu, réglages, fiches modèles).
const EXTRA_FILES = [
  "lib/nav.ts",
  "lib/model-cards.ts",
  "lib/fixtures/settings.ts",
  "lib/fixtures/team.ts",
  "lib/fixtures/library.ts",
  "lib/agents/blocks.ts",
  "lib/agents/templates.ts",
  "lib/agents/node-config.ts",
  "lib/agents/readiness.ts",
  "lib/agents/summarize.ts",
];
const FILES = [...walk(join(ROOT, "routes")), ...walk(join(ROOT, "components")), ...EXTRA_FILES.map((f) => join(ROOT, f))];

const STRING = "(\"(?:[^\"\\\\]|\\\\.)*\"|'(?:[^'\\\\]|\\\\.)*'|`(?:[^`\\\\]|\\\\.)*`)";
const PROP_RE = new RegExp(`\\b(?:title|description|label|placeholder|aria-label|body|name|role|subtitle)\\s*[:=]\\s*\\{?\\s*${STRING}`, "g");
const JSX_TEXT_RE = />([^<>{}]+)</g;

/** Textes affichés d'un fichier : texte JSX + littéraux de title/description/label/placeholder/aria-label/body. */
function displayedText(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
  return [
    ...[...code.matchAll(JSX_TEXT_RE)].map((m) => m[1] ?? ""),
    ...[...code.matchAll(PROP_RE)].map((m) => (m[1] ?? "").slice(1, -1)),
  ];
}

/** Fichiers (chemin relatif à renderer/) dont un texte affiché contient `re`. */
export function jsxTextMatches(re: RegExp): string[] {
  return FILES.filter((f) => displayedText(readFileSync(f, "utf8")).some((t) => re.test(t))).map((f) =>
    relative(ROOT, f),
  );
}

// [motif interdit à l'écran, fichiers autorisés]. IMAP reste permis dans le dialogue de connexion
// d'un compte (seul endroit où l'avocat saisit un serveur IMAP).
// `\b` ne voit pas « é » comme une lettre : on utilise un lookahead sur les lettres accentuées.
export const INDEX_RE = /index(?:é|ée|és|ées|ation|eur|er)(?![a-zà-ÿ])/i;

// Le mot « pack » à l'écran ; pas un identifiant de code (`pack.version`, `"pack"`) capté par le scan.
export const PACK_RE = /(?<!["'.])\bpacks?\b(?!["'.[])/i;

const RULES: Array<[RegExp, string[]]> = [
  [/Ollama/, []],
  [/\bIMAP\b/, ["routes/settings/ConnectAccountDialog.tsx"]],
  [/embeddings?|\(RAG\)/i, []],
  [/\(test\)|arrive bientôt/, []],
  [/Lancez Praxia pour/, []],
  [/Glisse une affaire/, []],
  [/pièce\(s\)/, []],
  [INDEX_RE, []],
  // « pack » : jargon produit. À l'écran on dit « bibliothèque juridique ».
  [PACK_RE, []],
  // Jargon de développement dans un message d'erreur (« Backend injoignable », « Lancez pnpm dev:full »). Le bandeau du
  // tableau de bord n'apparaît qu'en mode développement (`import.meta.env.DEV`).
  [/pnpm|\bbackend\b|services locaux/i, ["routes/DashboardRoute.tsx"]],
  // Ancien nom de l'assistant, et anglicismes de bouton.
  [/\bAlia\b/, []],
  [/^\s*Sync\s*$/, []],
  // Rien n'est annoncé « bientôt » : ce qui n'est pas livré n'est pas montré.
  [/\bbientôt\b/i, []],
  // Le cabinet parle d'affaires, pas de dossiers (le « dossier » du Mac, lui, reste un dossier).
  [/Chargement des dossiers/, []],
  // Exemples de formulaire repris des données de test : un avocat croirait à une vraie partie.
  [/Rhône-Mécanique|Camille Martin/, []],
];

describe("textes affichés en français simple", () => {
  it("scanne bien des fichiers", () => {
    expect(FILES.length).toBeGreaterThan(50);
  });

  it("détecte un littéral JSX et une prop interdits (le scan n'est pas vide)", () => {
    const sample = '<p title="Pièces indexées">Ollama</p> // IMAP en commentaire';
    const texts = displayedText(sample);
    expect(texts).toContain("Ollama");
    expect(texts).toContain("Pièces indexées");
    expect(texts.join(" ")).not.toMatch(/IMAP/);
  });

  it("la règle « index » attrape indexé/indexation/Réindexer… et pas les mots voisins", () => {
    for (const ok of ["Texte indexé", "pièces indexées", "Indexation", "Indexeur", "Réindexer", "réindexation", "indexé."]) {
      expect(INDEX_RE.test(ok), ok).toBe(true);
    }
    for (const ko of ["Relire", "lastIndex", "index de recherche", "Classement des pièces", "reindexable"]) {
      expect(INDEX_RE.test(ko), ko).toBe(false);
    }
  });

  it("la règle « pack » attrape le mot affiché, pas les identifiants", () => {
    for (const ok of ["Pack juridique", "Mise à jour du pack juridique", "Packs juridiques installés", "pack officiel"]) {
      expect(PACK_RE.test(ok), ok).toBe(true);
    }
    for (const ko of ['new Set(["storage", "pack"])', "${pack.version}", "status.packs[0]", "package", "Bibliothèque juridique"]) {
      expect(PACK_RE.test(ko), ko).toBe(false);
    }
  });

  it.each(RULES)("aucun texte affiché ne contient %s", (re, allowed) => {
    expect(jsxTextMatches(re).filter((f) => !allowed.includes(f))).toEqual([]);
  });
});

describe("typographie française", () => {
  // `{pct}%` collé au nombre : « 12% » au lieu de « 12 % ». Les styles (`width: \`${pct}%\``) ne sont pas affichés.
  const STUCK_PERCENT = /(?:\}|\d)%(?=\s*<)/;

  it("le contrôle attrape un pourcentage collé", () => {
    expect(STUCK_PERCENT.test("<span>{Math.round(scale * 100)}%</span>")).toBe(true);
    expect(STUCK_PERCENT.test("<span>{pct}\u00a0%</span>")).toBe(false);
    expect(STUCK_PERCENT.test("style={{ width: `${pct}%` }} />")).toBe(false);
  });

  it("aucun pourcentage affiché n'est collé au nombre", () => {
    const stuck = FILES.filter((f) => STUCK_PERCENT.test(readFileSync(f, "utf8"))).map((f) => relative(ROOT, f));
    expect(stuck).toEqual([]);
  });
});

describe("formatPieceCount", () => {
  it("accorde le mot pièce", () => {
    expect(formatPieceCount(0)).toBe("Aucune pièce");
    expect(formatPieceCount(1)).toBe("1 pièce");
    expect(formatPieceCount(2)).toBe("2 pièces");
  });
});
