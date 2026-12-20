import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { loadMcpTools } from "../../../src/api/v1/praxia/agent/mcp";
import { openPraxiaDb } from "../../../src/persistence/db.js";

const cabinetServerPath = fileURLToPath(
  new URL("../../../../praxia-mcp-cabinet/dist/server.js", import.meta.url),
);

// Sans build, les tests stdio ÉCHOUENT (jamais ignorés : un « vert » sans eux serait un faux vert).
function requireCabinetServerBuilt(): void {
  if (!existsSync(cabinetServerPath)) {
    throw new Error(`${cabinetServerPath} introuvable : compiler le serveur MCP avant les tests : pnpm --filter @praxia/mcp-cabinet build`);
  }
}

function seedTestEnv(): { dir: string; keyHex: string } {
  const dir = mkdtempSync(join(tmpdir(), "praxia-mcp-cab-"));
  const key = randomBytes(32);
  const keyHex = key.toString("hex");
  const db = openPraxiaDb({ path: join(dir, "praxia.db"), key });
  db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run(
    "cab-1",
    "Test",
    0,
    "2026-07-08T00:00:00.000Z",
  );
  db.close();
  return { dir, keyHex };
}

/** Pose la clé, le dossier et le cabinet dans l'environnement du backend le temps de `fn`, puis restaure. */
async function withBackendCabinetEnv<T>(keyHex: string, dir: string, fn: () => Promise<T>): Promise<T> {
  const saved = { key: process.env.PRAXIA_DB_KEY, dir: process.env.PRAXIA_DATA_DIR, cab: process.env.PRAXIA_CABINET_ID };
  process.env.PRAXIA_DB_KEY = keyHex;
  process.env.PRAXIA_DATA_DIR = dir;
  process.env.PRAXIA_CABINET_ID = "cab-1";
  try {
    return await fn();
  } finally {
    for (const [name, value] of [["PRAXIA_DB_KEY", saved.key], ["PRAXIA_DATA_DIR", saved.dir], ["PRAXIA_CABINET_ID", saved.cab]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

/** Nombre de processus dont l'environnement de lancement (`ps eww`) contient `needle`. */
function processesWhoseLaunchEnvContains(needle: string): number {
  // `ps` lui-même est lancé sans la clé : sinon il se trouverait dans sa propre sortie.
  const out = execFileSync("ps", ["axeww", "-o", "command="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env: { PATH: process.env.PATH ?? "" } });
  return out.split("\n").filter((line) => line.includes(needle)).length;
}

describe("mcp-cabinet integration", () => {
  it(
    "expose search_clients",
    async () => {
      requireCabinetServerBuilt();
      const { dir, keyHex } = seedTestEnv();
      await withBackendCabinetEnv(keyHex, dir, async () => {
        // Forme du connecteur de l'app : la clé vient du backend, remise par le descripteur 3.
        const { tools, close } = await loadMcpTools([
          { command: process.execPath, args: [cabinetServerPath], env: { ELECTRON_RUN_AS_NODE: "1" }, cabinetAccess: true },
        ]);
        try {
          expect(Object.keys(tools)).toContain("search_clients");
          expect(Object.keys(tools)).toContain("chercher_emails");
          expect(Object.keys(tools)).toContain("lire_fil_email");
          expect(Object.keys(tools)).not.toContain("link_email_to_client");
          type Exec = { execute: (i: unknown, o: unknown) => Promise<unknown> };
          const out = JSON.stringify(await (tools.search_clients as unknown as Exec).execute({ query: "a" }, { toolCallId: "t", messages: [] }));
          expect(out).not.toMatch(/manquante|isError":true/);
        } finally {
          await close();
        }
      });
    },
    20000,
  );

  it(
    "avec cabinetAccess, le vrai connecteur reçoit du backend la clé et le dossier (aucune clé dans sa surcharge)",
    async () => {
      requireCabinetServerBuilt();
      const { dir, keyHex } = seedTestEnv();
      const saved = { key: process.env.PRAXIA_DB_KEY, dir: process.env.PRAXIA_DATA_DIR, cab: process.env.PRAXIA_CABINET_ID };
      process.env.PRAXIA_DB_KEY = keyHex;
      process.env.PRAXIA_DATA_DIR = dir;
      process.env.PRAXIA_CABINET_ID = "cab-1";
      try {
        const spec = { command: process.execPath, args: [cabinetServerPath], env: { ELECTRON_RUN_AS_NODE: "1" } };
        type Exec = { execute: (i: unknown, o: unknown) => Promise<unknown> };
        const search = async (cfg: Parameters<typeof loadMcpTools>[0][number]): Promise<string> => {
          const { tools, close } = await loadMcpTools([cfg]);
          try {
            const out = await (tools.search_clients as unknown as Exec).execute({ query: "a" }, { toolCallId: "t", messages: [] });
            return JSON.stringify(out);
          } catch (e) {
            return `THROWN ${String(e)}`;
          } finally {
            await close();
          }
        };
        // Avec l'accès cabinet : le connecteur ouvre la base chiffrée et répond.
        const withAccess = await search({ ...spec, cabinetAccess: true });
        expect(withAccess).not.toMatch(/manquante|isError":true|THROWN/);
        // Sans l'accès cabinet : il n'a ni clé ni dossier, la même recherche échoue.
        const withoutAccess = await search(spec);
        expect(withoutAccess).toMatch(/manquante|isError":true|THROWN/);
      } finally {
        for (const [name, value] of [["PRAXIA_DB_KEY", saved.key], ["PRAXIA_DATA_DIR", saved.dir], ["PRAXIA_CABINET_ID", saved.cab]] as const) {
          if (value === undefined) delete process.env[name];
          else process.env[name] = value;
        }
      }
    },
    30000,
  );

  it(
    "le connecteur lancé avec cabinetAccess n'a pas la clé dans son environnement de lancement (ps eww)",
    async () => {
      requireCabinetServerBuilt();
      const { dir, keyHex } = seedTestEnv();
      await withBackendCabinetEnv(keyHex, dir, async () => {
        const spec = { command: process.execPath, args: [cabinetServerPath], env: { ELECTRON_RUN_AS_NODE: "1" } };
        // Témoin : la même clé passée dans l'environnement de lancement se lit dans `ps eww`.
        const control = await loadMcpTools([{ ...spec, env: { ...spec.env, PRAXIA_DB_KEY: keyHex } }]);
        try {
          expect(processesWhoseLaunchEnvContains(keyHex)).toBeGreaterThan(0);
        } finally {
          await control.close();
        }
        const { tools, close } = await loadMcpTools([{ ...spec, cabinetAccess: true }]);
        try {
          expect(Object.keys(tools)).toContain("search_clients");
          expect(processesWhoseLaunchEnvContains(keyHex)).toBe(0);
        } finally {
          await close();
        }
        // Même si l'env déclaré du connecteur porte la clé, elle n'atteint pas son environnement de lancement.
        const declared = await loadMcpTools([{ ...spec, env: { ...spec.env, PRAXIA_DB_KEY: keyHex }, cabinetAccess: true }]);
        try {
          type Exec = { execute: (i: unknown, o: unknown) => Promise<unknown> };
          const out = JSON.stringify(await (declared.tools.search_clients as unknown as Exec).execute({ query: "a" }, { toolCallId: "t", messages: [] }));
          expect(out).not.toMatch(/manquante|isError":true/);
          expect(processesWhoseLaunchEnvContains(keyHex)).toBe(0);
        } finally {
          await declared.close();
        }
      });
    },
    30000,
  );

  it(
    "write tools présents quand PRAXIA_MCP_CABINET_WRITE=1",
    async () => {
      requireCabinetServerBuilt();
      const { dir, keyHex } = seedTestEnv();
      await withBackendCabinetEnv(keyHex, dir, async () => {
        const { tools, close } = await loadMcpTools([
          {
            command: process.execPath,
            args: [cabinetServerPath],
            env: { ELECTRON_RUN_AS_NODE: "1", PRAXIA_MCP_CABINET_WRITE: "1" },
            cabinetAccess: true,
          },
        ]);
        try {
          expect(Object.keys(tools)).toContain("link_email_to_client");
          expect(Object.keys(tools)).toContain("link_email_to_affaire");
        } finally {
          await close();
        }
      });
    },
    20000,
  );
});
