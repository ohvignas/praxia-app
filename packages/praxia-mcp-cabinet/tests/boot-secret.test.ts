// La clé de la base arrive au connecteur par le descripteur 3, pas par son environnement de lancement (#520).
// Chaque cas lance un vrai processus Node : le descripteur 3 et l'arrêt du processus ne se simulent pas.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const bootSecretPath = fileURLToPath(new URL("../src/boot-secret.ts", import.meta.url));
const FAKE_KEY = "ab".repeat(32);

// Le script de l'enfant : lit le secret puis rend ce qu'il voit, sans jamais imprimer la valeur de la clé.
const childScript = `
const { readBootSecretFromFd } = await import(${JSON.stringify(bootSecretPath)});
await readBootSecretFromFd(process.env);
process.stdout.write(JSON.stringify({
  keyMatches: process.env.PRAXIA_DB_KEY === ${JSON.stringify(FAKE_KEY)},
  hasKey: process.env.PRAXIA_DB_KEY !== undefined,
  hasFdVar: process.env.PRAXIA_SECRETS_FD !== undefined,
}));
`;

function runChild(fd3Payload: string | null, extraEnv: Record<string, string> = {}, keepFdOpen = false): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", childScript], {
      env: { PATH: process.env.PATH ?? "", ...extraEnv, ...(fd3Payload === null ? {} : { PRAXIA_SECRETS_FD: "3" }) },
      stdio: ["ignore", "pipe", "pipe", fd3Payload === null ? "ignore" : "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout!.on("data", (b: Buffer) => (stdout += b.toString()));
    child.stderr!.on("data", (b: Buffer) => (stderr += b.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    if (fd3Payload !== null) {
      const fd3 = child.stdio[3] as NodeJS.WritableStream;
      if (keepFdOpen) fd3.write(fd3Payload);
      else fd3.end(fd3Payload);
    }
  });
}

describe("readBootSecretFromFd", () => {
  it("lit la clé sur le descripteur, la pose dans process.env, retire PRAXIA_SECRETS_FD", async () => {
    const res = await runChild(JSON.stringify({ PRAXIA_DB_KEY: FAKE_KEY }) + "\n");
    expect(res.code, res.stderr).toBe(0);
    expect(JSON.parse(res.stdout)).toEqual({ keyMatches: true, hasKey: true, hasFdVar: false });
  });

  it("seul le descripteur fait foi : une clé héritée du lancement est remplacée", async () => {
    const res = await runChild(JSON.stringify({ PRAXIA_DB_KEY: FAKE_KEY }), { PRAXIA_DB_KEY: "cd".repeat(32) });
    expect(res.code, res.stderr).toBe(0);
    expect(JSON.parse(res.stdout)).toMatchObject({ keyMatches: true });
  });

  it("aucune clé sur le descripteur : rien n'est posé, le processus continue", async () => {
    const res = await runChild("{}\n");
    expect(res.code, res.stderr).toBe(0);
    expect(JSON.parse(res.stdout)).toEqual({ keyMatches: false, hasKey: false, hasFdVar: false });
  });

  it("sans PRAXIA_SECRETS_FD : ne lit rien, l'environnement reste tel quel", async () => {
    const res = await runChild(null);
    expect(res.code, res.stderr).toBe(0);
    expect(JSON.parse(res.stdout)).toEqual({ keyMatches: false, hasKey: false, hasFdVar: false });
  });

  it("descripteur jamais fermé par le backend : abandon borné, sortie 1, message sans la valeur", async () => {
    const started = Date.now();
    const res = await runChild(`{"PRAXIA_DB_KEY":"${"9f".repeat(32)}"`, {}, true);
    expect(res.code).toBe(1);
    expect(Date.now() - started).toBeLessThan(8000);
    expect(res.stderr).toContain("secret de démarrage invalide");
    expect(res.stderr).not.toContain("9f9f");
  }, 15000);

  it.each([
    ["JSON illisible", `{"PRAXIA_DB_KEY":"${"9f".repeat(31)}`],
    ["clé qui n'est pas 64 hexadécimaux", JSON.stringify({ PRAXIA_DB_KEY: `${"9f".repeat(31)}zz` })],
    ["nom hors liste", JSON.stringify({ PRAXIA_DB_KEY: "9f".repeat(32), PRAXIA_LICENSE_KEY: "x" })],
    ["pas un objet", JSON.stringify(["9f".repeat(32)])],
  ])("entrée invalide (%s) : sortie 1, message sans la valeur", async (_label, payload) => {
    const res = await runChild(payload);
    expect(res.code).toBe(1);
    expect(res.stderr).toContain("secret de démarrage invalide");
    expect(res.stderr).not.toContain("9f9f");
    expect(res.stdout).toBe("");
  });
});
