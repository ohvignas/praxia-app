// Test STATIQUE (lecture des sources) : aucun processus lancé par le principal ne reçoit l'environnement hérité
// entier. Interdits dans packages/desktop/electron/**/*.ts :
//   - `...process.env` (recopie de tout l'environnement dans un nouvel environnement) ;
//   - `env: process.env` dans les options d'un appel spawn / spawnSync / execFile / execFileSync / exec / execSync / fork.
// Et le principal de l'app empaquetée remplace son propre PATH par le PATH fixe du système (lancements par simple nom).
/* eslint-disable security/detect-non-literal-fs-filename -- lecture des sources du dépôt. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const ELECTRON_DIR = path.resolve(__dirname, "..", "electron");
const CHILD_PROCESS_CALLS = new Set(["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"]);

/**
 * Exceptions EXPLICITES, chacune avec sa raison. Le test échoue aussi si une exception ne correspond plus à rien
 * (la liste reste exacte).
 */
const EXCEPTIONS: Readonly<Record<string, string>> = {
  // Ollama hérite encore de process.env (OLLAMA_ORIGINS, OLLAMA_DEBUG, proxys…) : PR de suite C, même liste blanche
  // que le backend + valeurs forcées. Hors périmètre de #646.
  "ollama-manager.ts": "Ollama — PR de suite C",
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (name.endsWith(".ts") && !name.endsWith(".d.ts") && !name.includes(".test.")) out.push(full);
  }
  return out;
}

function isProcessEnv(node: ts.Node): boolean {
  return ts.isPropertyAccessExpression(node) && node.getText() === "process.env";
}

function calleeName(call: ts.CallExpression): string | null {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return null;
}

function violations(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found: string[] = [];
  const where = (node: ts.Node) => `${path.relative(ELECTRON_DIR, file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const visit = (node: ts.Node) => {
    if (ts.isSpreadAssignment(node) && isProcessEnv(node.expression)) found.push(`${where(node)} ...process.env`);
    if (ts.isCallExpression(node)) {
      const name = calleeName(node);
      if (name !== null && CHILD_PROCESS_CALLS.has(name)) {
        for (const arg of node.arguments) {
          if (!ts.isObjectLiteralExpression(arg)) continue;
          for (const prop of arg.properties) {
            if (ts.isPropertyAssignment(prop) && prop.name.getText() === "env" && isProcessEnv(prop.initializer)) {
              found.push(`${where(prop)} ${name}(…, { env: process.env })`);
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("aucun lancement du principal avec l'environnement hérité entier", () => {
  const files = sourceFiles(ELECTRON_DIR);

  it("parcourt bien les sources (garde-fou du test lui-même)", () => {
    expect(files.some((f) => f.endsWith(`${path.sep}main.ts`))).toBe(true);
    expect(files.some((f) => f.includes(`${path.sep}praxia-link${path.sep}`))).toBe(true);
  });

  it("aucun `...process.env` ni `env: process.env` passé à spawn/execFile/fork hors exceptions commentées", () => {
    const offending = files
      .filter((f) => !(path.relative(ELECTRON_DIR, f) in EXCEPTIONS))
      .flatMap((f) => violations(f));
    expect(offending).toEqual([]);
  });

  it("chaque exception correspond encore à un cas réel (sinon la retirer)", () => {
    for (const relative of Object.keys(EXCEPTIONS)) {
      expect(violations(path.join(ELECTRON_DIR, relative)).length, relative).toBeGreaterThan(0);
    }
  });

  it("le détecteur voit bien les deux formes interdites", () => {
    const probe = path.join(ELECTRON_DIR, "main.ts");
    const fake = (code: string) => {
      const source = ts.createSourceFile(probe, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      let hits = 0;
      const visit = (node: ts.Node) => {
        if (ts.isSpreadAssignment(node) && isProcessEnv(node.expression)) hits += 1;
        if (ts.isCallExpression(node) && CHILD_PROCESS_CALLS.has(calleeName(node) ?? "")) {
          for (const arg of node.arguments) {
            if (ts.isObjectLiteralExpression(arg)) {
              for (const prop of arg.properties) {
                if (ts.isPropertyAssignment(prop) && prop.name.getText() === "env" && isProcessEnv(prop.initializer)) hits += 1;
              }
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      return hits;
    };
    expect(fake(`spawn("x", [], { env: process.env });`)).toBe(1);
    expect(fake(`child_process.execFile("x", [], { env: { ...process.env, A: "1" } });`)).toBe(1);
    expect(fake(`resolveSomething({ env: process.env });`)).toBe(0);
  });

  it("app empaquetée : le principal remplace son PATH hérité par le PATH fixe du système", () => {
    const main = readFileSync(path.join(ELECTRON_DIR, "main.ts"), "utf8");
    expect(main).toMatch(/if \(app\.isPackaged\) process\.env\.PATH = systemPath\(process\.platform, process\.env\);/);
  });
});
