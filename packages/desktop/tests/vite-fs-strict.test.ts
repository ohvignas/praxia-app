// Serveur de dev Vite en mode navigateur partagé (dev-app) : avec PRAXIA_VITE_FS_STRICT=1, `/@fs/` ne sert que
// packages/desktop et ses dépendances, jamais le reste du dépôt (données de dev, fichiers de secrets…).
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createServer, type ViteDevServer } from "vite";

const desktopDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(desktopDir, "..", "..");
let server: ViteDevServer | null = null;

async function status(url: string): Promise<number> {
  const res = await fetch(url);
  await res.arrayBuffer(); // corps lu : aucune connexion ne reste ouverte à la fermeture
  return res.status;
}

async function start(strict: boolean): Promise<string> {
  if (strict) process.env.PRAXIA_VITE_FS_STRICT = "1";
  else delete process.env.PRAXIA_VITE_FS_STRICT;
  server = await createServer({
    configFile: path.join(desktopDir, "vite.config.ts"),
    root: desktopDir,
    logLevel: "silent",
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { port: 0, strictPort: false, host: "127.0.0.1" },
  });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("adresse du serveur inconnue");
  return `http://127.0.0.1:${address.port}`;
}

// Lien symbolique posé DANS packages/desktop vers un fichier du dépôt hors du périmètre : le chemin écrit est permis,
// le chemin réel ne l'est pas.
const link = path.join(desktopDir, ".vite-fs-strict-test-link");

afterEach(async () => {
  await server?.close();
  server = null;
  delete process.env.PRAXIA_VITE_FS_STRICT;
  fs.rmSync(link, { force: true });
}, 30_000);

const outside = ["pnpm-workspace.yaml", "package.json"].map((f) => path.join(repoRoot, f));

describe("vite /@fs/ — PRAXIA_VITE_FS_STRICT", () => {
  it("strict : un fichier du dépôt hors de packages/desktop est refusé (403), le desktop reste servi", async () => {
    const base = await start(true);
    for (const file of outside) {
      expect(await status(`${base}/@fs${file}`), file).toBe(403);
    }
    expect(await status(`${base}/@fs${path.join(desktopDir, "package.json")}`)).toBe(200);
    // Liens de pnpm vers TOUS les paquets du dépôt (node_modules/.pnpm/node_modules/@praxia/*) : refusés.
    const hoisted = path.join(repoRoot, "node_modules", ".pnpm", "node_modules", "@praxia", "server", "package.json");
    expect(await status(`${base}/@fs${hoisted}`)).toBe(403);
    // Lien symbolique sous packages/desktop vers un fichier hors périmètre : refusé (chemin réel comparé).
    fs.symlinkSync(path.join(repoRoot, "pnpm-workspace.yaml"), link);
    expect(await status(`${base}/@fs${link}`)).toBe(403);
    // Une dépendance réelle (magasin pnpm) reste servie.
    const reactDir = fs.realpathSync(path.join(desktopDir, "node_modules", "react"));
    expect(await status(`${base}/@fs${path.join(reactDir, "package.json")}`)).toBe(200);
    // L'interface se charge toujours : page et point d'entrée transformés.
    expect(await status(`${base}/`)).toBe(200);
    expect(await status(`${base}/renderer/main.tsx`)).toBe(200);
  }, 30_000);

  it("strict : un lien symbolique posé dans packages/desktop vers le reste du dépôt est refusé (chemin réel jugé)", async () => {
    const dir = path.join(desktopDir, `.vite-fs-strict-lien-${process.pid}`);
    fs.mkdirSync(dir, { recursive: true });
    try {
      fs.symlinkSync(repoRoot, path.join(dir, "depot"));
      const base = await start(true);
      for (const rel of ["pnpm-workspace.yaml", "package.json"]) {
        expect(await status(`${base}/@fs${path.join(dir, "depot", rel)}`), rel).toBe(403);
        expect(await status(`${base}${path.join(dir, "depot", rel).slice(desktopDir.length)}`), `relatif ${rel}`).toBe(403);
      }
      // Liens pnpm vers tous les paquets de l'espace de travail : refusés aussi, par /@fs/ comme par /@id/.
      expect(await status(`${base}/@fs${path.join(repoRoot, "node_modules", ".pnpm", "node_modules", "@praxia", "server", "package.json")}`)).toBe(403);
      expect(await status(`${base}/@id/${path.join(dir, "depot", "pnpm-workspace.yaml")}`)).toBe(403);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("sans la variable : comportement de dev inchangé (le témoin prouve que le test sait voir la fuite)", async () => {
    const base = await start(false);
    expect(await status(`${base}/@fs${outside[0]}`)).toBe(200);
  }, 30_000);
});
