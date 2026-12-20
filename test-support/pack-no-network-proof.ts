import { execFile, spawn, spawnSync } from "node:child_process";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

import { NETWORK_DISABLED, isForbiddenCommand, scrubSecretEnv } from "./pack-no-network.js";

const leaks = (globalThis as { __praxiaNetworkLeaks?: string[] }).__praxiaNetworkLeaks as string[];
/** Les tentatives bloquées exprès sont purgées pour ne pas faire échouer l'afterEach du verrou. */
const drain = (): string[] => leaks.splice(0);

/** Preuves du verrou réseau commun ; appelé par un fichier de test dans chaque package. */
export function registerNoNetworkProofTests(): void {
  describe("verrou réseau commun (T14-h)", () => {
    it("fetch global bloqué", async () => {
      await expect(fetch("https://example.com/x")).rejects.toThrow(NETWORK_DISABLED);
      expect(drain()).toHaveLength(1);
    });

    it("http.get / https.request bloqués", () => {
      expect(() => http.get("http://example.com/")).toThrow(NETWORK_DISABLED);
      expect(() => https.request("https://example.com/")).toThrow(NETWORK_DISABLED);
      expect(drain()).toHaveLength(2);
    });

    it("net.connect vers un hôte externe bloqué", () => {
      expect(() => net.connect(443, "example.com")).toThrow(NETWORK_DISABLED);
      expect(drain()).toHaveLength(1);
    });

    it("requête undici bloquée (si undici est résoluble)", async () => {
      let undici: { request: (u: string) => Promise<unknown> } | undefined;
      try {
        const req = createRequire(import.meta.url);
        undici = req(req.resolve("undici", { paths: [process.cwd()] }));
      } catch {
        return; // undici absent de ce package : rien à prouver
      }
      await expect(undici?.request("https://example.com/")).rejects.toThrow(NETWORK_DISABLED);
      expect(drain()).toHaveLength(1);
    });

    it("spawn de fly / flyctl / wrangler bloqué, bash -c true passe", () => {
      expect(() => spawn("fly", ["status"])).toThrow(NETWORK_DISABLED);
      expect(() => spawnSync("flyctl", ["--version"])).toThrow(NETWORK_DISABLED);
      expect(() => execFile("wrangler", ["whoami"], () => undefined)).toThrow(NETWORK_DISABLED);
      expect(() => spawnSync("bash", ["-c", "fly deploy"])).toThrow(NETWORK_DISABLED);
      expect(drain()).toHaveLength(4);
      expect(spawnSync("bash", ["-c", "true"]).status).toBe(0);
      expect(isForbiddenCommand("/usr/local/bin/flyctl")).toBe(true);
      expect(isForbiddenCommand("echo fly")).toBe(false);
    });

    it("un fetch injecté par le test (stubGlobal) reste utilisable", async () => {
      const { vi } = await import("vitest");
      vi.stubGlobal("fetch", () => Promise.resolve(new Response("ok")));
      try {
        expect(await (await fetch("https://example.com")).text()).toBe("ok");
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("jetons purgés de l'environnement", () => {
      for (const k of ["FLY_API_TOKEN", "FLY_ACCESS_TOKEN", "OPENROUTER_API_KEY", "CLOUDFLARE_API_TOKEN", "PISTE_CLIENT_SECRET"]) {
        expect(process.env[k]).toBeUndefined();
      }
      const env: NodeJS.ProcessEnv = {
        FLY_API_TOKEN: "x", FLY_PACK_API_TOKEN: "x", FLY_ACCESS_TOKEN: "x", OPENROUTER_API_KEY: "x",
        R2_PACK_ACCESS_KEY_ID: "x", R2_PACK_SECRET_ACCESS_KEY: "x", CLOUDFLARE_API_TOKEN: "x",
        BUNNY_STORAGE_KEY: "x", PISTE_CLIENT_SECRET: "x", PATH: "/bin", FLY_REGION: "cdg",
      };
      scrubSecretEnv(env);
      expect(Object.keys(env).sort()).toEqual(["FLY_REGION", "PATH"]);
    });
  });
}
