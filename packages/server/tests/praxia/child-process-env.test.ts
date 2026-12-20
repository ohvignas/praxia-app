// Ce que voit un processus lancé par le backend. Les secrets que l'app donne au backend par son environnement ne
// doivent atteindre ni un outil tiers de documents, ni un connecteur MCP (sauf le dossier et l'identifiant du cabinet).
import { spawn } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { mcpProcessEnv } from "../../src/api/v1/praxia/agent/mcp";
import { defaultRunCommand } from "../../src/api/v1/praxia/cases/document-converter";
import { run as runPdfTool } from "../../src/api/v1/praxia/cases/document-pages";
import { isAllowedToolVariable, toolEnv } from "../../src/api/v1/praxia/cases/tool-env";

const SECRETS = {
  PRAXIA_LICENSE_KEY: "cle-de-licence-fictive-0001",
  PRAXIA_DB_KEY: "cle-de-base-fictive-0002",
  PRAXIA_INTERNAL_TOKEN: "jeton-interne-fictif-0003",
  PRAXIA_BRIDGE_TOKEN: "jeton-pont-fictif-0004",
  PRAXIA_IMPORT_GRANT_TOKEN: "jeton-import-fictif-0005",
  PRAXIA_LEGAL_API_TOKEN: "jeton-juridique-fictif-0006", // gitleaks:allow
  SOME_API_KEY: "cle-tierce-fictive-0007",
  // Nom anodin, sans rien qui évoque un secret : une liste de retrait le laisserait passer.
  FOO_INTERNE: "valeur-interne-fictive-0008",
  DATABASE_URL: "postgres://utilisateur:motdepasse-fictif-0009@hote/base",
  HTTPS_PROXY: "http://utilisateur:motdepasse-fictif-0010@proxy:8080",
};
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const [k, v] of Object.entries(SECRETS)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
});
afterEach(() => {
  for (const k of Object.keys(SECRETS)) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

/** Lance réellement `/usr/bin/env` avec l'environnement donné et rend ce que le processus fils voit. */
function seenBy(env: NodeJS.ProcessEnv | Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("/usr/bin/env", [], { env, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (b: Buffer) => (out += b.toString()));
    child.on("error", reject);
    child.on("close", () => resolve(out));
  });
}

describe("outils tiers de documents", () => {
  it("toolEnv is a strict allow-list: only the documented variables pass, whatever the others are called", () => {
    const env = toolEnv({
      ...SECRETS,
      PATH: "/usr/bin", HOME: "/Users/x", USER: "x", LOGNAME: "x", TMPDIR: "/tmp/x", LANG: "fr_FR.UTF-8", LC_ALL: "fr_FR.UTF-8", TZ: "Europe/Paris", DOCLING_DEVICE: "cpu",
      PYTHONPATH: "/p", HF_HOME: "/h", GITHUB_TOKEN: "t", AWS_SECRET_ACCESS_KEY: "s", R2_ACCESS: "r", OLLAMA_BASE_URL: "http://127.0.0.1:11434", NODE_OPTIONS: "--inspect", UNSET: undefined,
    });
    expect(env).toEqual({ PATH: "/usr/bin", HOME: "/Users/x", USER: "x", LOGNAME: "x", TMPDIR: "/tmp/x", LANG: "fr_FR.UTF-8", LC_ALL: "fr_FR.UTF-8", TZ: "Europe/Paris", DOCLING_DEVICE: "cpu" });
  });

  it("an unknown variable with a harmless name never reaches a tool really launched", async () => {
    const res = await defaultRunCommand("/usr/bin/env", []);
    expect(res.stdout).not.toContain("FOO_INTERNE");
    expect(res.stdout).not.toContain(SECRETS.FOO_INTERNE);
    expect(res.stdout).not.toContain("motdepasse-fictif");
    const names = res.stdout.split("\n").filter(Boolean).map((line) => line.split("=")[0]!);
    for (const name of names) expect(isAllowedToolVariable(name), name).toBe(true);
  });

  it("a converter really launched sees none of the secrets, and still has PATH", async () => {
    const res = await defaultRunCommand("/usr/bin/env", []);
    expect(res.exitCode).toBe(0);
    for (const value of Object.values(SECRETS)) expect(res.stdout).not.toContain(value);
    expect(res.stdout).not.toMatch(/^PRAXIA_/m);
    expect(res.stdout).toMatch(/^PATH=/m);
  });

  it("a PDF tool really launched sees none of the secrets", async () => {
    const res = await runPdfTool("/usr/bin/env", [], 10_000);
    expect(res.code).toBe(0);
    for (const value of Object.values(SECRETS)) expect(res.stdout).not.toContain(value);
    expect(res.stdout).toMatch(/^PATH=/m);
  });

  it("control: without the filter the same process would see them", async () => {
    const out = await seenBy(process.env);
    expect(out).toContain(SECRETS.PRAXIA_LICENSE_KEY);
    expect(out).toContain(SECRETS.PRAXIA_DB_KEY);
    expect(out).toContain(SECRETS.FOO_INTERNE);
  });
});

describe("connecteurs MCP", () => {
  it("a connector really launched sees neither the license key nor the internal tokens", async () => {
    const out = await seenBy(mcpProcessEnv({ command: "x", args: [] }));
    for (const name of ["PRAXIA_LICENSE_KEY", "PRAXIA_INTERNAL_TOKEN", "PRAXIA_BRIDGE_TOKEN", "PRAXIA_IMPORT_GRANT_TOKEN", "PRAXIA_LEGAL_API_TOKEN", "SOME_API_KEY"] as const) {
      expect(out).not.toContain(SECRETS[name]);
      expect(out).not.toContain(`${name}=`);
    }
    expect(out).toMatch(/^PATH=/m);
  });

  it("a connector without cabinet access really launched does not see the database key", async () => {
    process.env.PRAXIA_DATA_DIR = "/tmp/donnees-fictives";
    process.env.PRAXIA_CABINET_ID = "cab-fictif";
    try {
      const out = await seenBy(mcpProcessEnv({ command: "x", args: [], env: { ELECTRON_RUN_AS_NODE: "1" } }));
      expect(out).not.toContain(SECRETS.PRAXIA_DB_KEY);
      expect(out).not.toMatch(/^PRAXIA_/m);
      expect(out).toMatch(/^ELECTRON_RUN_AS_NODE=1$/m);
      // Même déclaré « accès cabinet », le connecteur ne la voit plus dans son environnement : elle lui est remise par
      // un descripteur hérité (#520). Il garde le dossier et l'identifiant du cabinet, qui ne sont pas des secrets.
      const cabinet = await seenBy(mcpProcessEnv({ command: "x", args: [], cabinetAccess: true }));
      expect(cabinet).not.toContain(SECRETS.PRAXIA_DB_KEY);
      expect(cabinet).not.toContain("PRAXIA_DB_KEY=");
      expect(cabinet).toMatch(/^PRAXIA_DATA_DIR=\/tmp\/donnees-fictives$/m);
    } finally {
      delete process.env.PRAXIA_DATA_DIR;
      delete process.env.PRAXIA_CABINET_ID;
    }
  });

  it("the cabinet connector receives the two non-secret cabinet variables only, plus its own override", () => {
    process.env.PRAXIA_DATA_DIR = "/tmp/donnees-fictives";
    process.env.PRAXIA_CABINET_ID = "cab-fictif";
    try {
      const env = mcpProcessEnv({ command: "x", args: [], env: { ELECTRON_RUN_AS_NODE: "1" }, cabinetAccess: true });
      const praxia = Object.keys(env).filter((k) => k.startsWith("PRAXIA_")).sort();
      expect(praxia).toEqual(["PRAXIA_CABINET_ID", "PRAXIA_DATA_DIR"]);
      expect(env.ELECTRON_RUN_AS_NODE).toBe("1");
      expect(env.FOO_INTERNE).toBeUndefined();
      // `cabinetAccess` doit être exactement `true` : toute autre valeur venue du JSON ne donne rien.
      const loose = mcpProcessEnv({ command: "x", args: [], cabinetAccess: "true" as unknown as boolean });
      expect(Object.keys(loose).some((k) => k.startsWith("PRAXIA_"))).toBe(false);
    } finally {
      delete process.env.PRAXIA_DATA_DIR;
      delete process.env.PRAXIA_CABINET_ID;
    }
  });
});
