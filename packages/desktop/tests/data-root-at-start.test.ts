// Changement de dossier de données pendant le démarrage (Touch ID, Ollama) : la clé et le sel décidés pour le dossier X
// ne servent jamais à ouvrir le dossier Y. main.ts ne se charge pas hors Electron : on vérifie le câblage.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const main = readFileSync(path.resolve(__dirname, "../electron/main.ts"), "utf8");

function bodyOf(signature: string): string {
  const start = main.indexOf(signature);
  expect(start, signature).toBeGreaterThan(0);
  return main.slice(start, main.indexOf("\n}\n", start));
}

describe("dossier de données capturé au démarrage", () => {
  it("startBackend reçoit le dossier attendu : la base lancée est ce dossier, et rien ne part s'il a changé", () => {
    const body = bodyOf("async function startBackend(");
    expect(body).toMatch(/^async function startBackend\(expectedDataRoot\?: string\): Promise<boolean> \{/);
    // Plus de relecture de praxiaStorage pour le dossier de la base.
    expect(body).not.toContain("praxiaStorage.dataRoot");
    expect(body).toContain("const dataDir = expectedDataRoot ?? praxiaStorage?.dataRoot;");
    expect(body).toContain("...(dataDir ? { dataDir } : {}),");
    // Contrôle après la dernière attente, juste avant le lancement.
    const guard = body.indexOf("if (expectedDataRoot !== undefined && praxiaStorage?.dataRoot !== expectedDataRoot) return false;");
    const lastAwait = body.lastIndexOf("await ", body.indexOf("const child = spawn("));
    expect(guard).toBeGreaterThan(lastAwait);
    expect(guard).toBeLessThan(body.indexOf("const child = spawn("));
  });

  it("startLocalServices : dossier changé après Touch ID ou Ollama ⇒ démarrage abandonné, clé et sel oubliés", () => {
    const body = bodyOf("async function startLocalServices(");
    const obtain = body.indexOf("await obtainDbKey(dataRootAtStart);");
    const ollama = body.indexOf("await startOllama();");
    const check = body.indexOf("abandonIfDataRootChanged(dataRootAtStart);", ollama);
    const backend = body.indexOf("await startBackend(dataRootAtStart);");
    expect(obtain).toBeGreaterThan(0);
    expect(check).toBeGreaterThan(ollama);
    expect(backend).toBeGreaterThan(check);
    expect(body).not.toContain("await startBackend();");
    const helper = bodyOf("function abandonIfDataRootChanged(");
    expect(helper).toContain("if (praxiaStorage?.dataRoot === dataRootAtStart) return;");
    expect(helper).toContain("praxiaDbKeyHex = null;");
    expect(helper).toContain("praxiaDbSalt = null;");
    expect(helper).toContain("throw new DataRootChangedError();");
  });

  it("chooseStorageConfig : la clé et le sel en mémoire sont oubliés avec l'ancien dossier", () => {
    const body = bodyOf("async function chooseStorageConfig(");
    const save = body.indexOf("praxiaStorage = saveStorageConfig(");
    const keyCleared = body.indexOf("praxiaDbKeyHex = null;");
    const saltCleared = body.indexOf("praxiaDbSalt = null;");
    expect(keyCleared).toBeGreaterThan(0);
    expect(saltCleared).toBeGreaterThan(0);
    expect(keyCleared).toBeLessThan(save);
    expect(saltCleared).toBeLessThan(save);
  });
});
