import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path, { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  type CuratedConnector,
  curatedConnectors,
  loadMcpSettings,
  resolveEnabledServers,
  saveMcpSettings,
} from "../electron/mcp-settings";

const legalConnector: CuratedConnector = {
  id: "legal-deadlines",
  label: "Échéances juridiques",
  description: "Calcul de délais.",
  resolve: () => ({ command: "/bin/electron", args: ["/srv/server.js"], env: { ELECTRON_RUN_AS_NODE: "1" } }),
};

const unavailableConnector: CuratedConnector = {
  id: "ghost",
  label: "Indisponible",
  description: "build absent",
  resolve: () => null,
};

describe("mcp-settings", () => {
  it("defaults to no enabled connectors when no file exists", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-mcp-"));
    expect(loadMcpSettings(configDir)).toMatchObject({ version: 1, enabled: [] });
  });

  it("round-trips enabled ids: save then load", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-mcp-"));
    saveMcpSettings(configDir, { version: 1, enabled: ["legal-deadlines"] });
    expect(loadMcpSettings(configDir).enabled).toEqual(["legal-deadlines"]);
  });

  it("returns defaults on a corrupt JSON file, without throwing", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-mcp-"));
    writeFileSync(path.join(configDir, "mcp-settings.json"), "{ not valid", "utf8");
    expect(() => loadMcpSettings(configDir)).not.toThrow();
    expect(loadMcpSettings(configDir).enabled).toEqual([]);
  });

  it("ignores non-string ids in a tampered file", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-mcp-"));
    writeFileSync(
      path.join(configDir, "mcp-settings.json"),
      JSON.stringify({ version: 1, enabled: ["legal-deadlines", 42, null] }),
      "utf8",
    );
    expect(loadMcpSettings(configDir).enabled).toEqual(["legal-deadlines"]);
  });

  it("resolveEnabledServers maps enabled ids → {command,args,env}", () => {
    const servers = resolveEnabledServers({ version: 1, enabled: ["legal-deadlines"] }, [legalConnector]);
    expect(servers).toEqual([
      { command: "/bin/electron", args: ["/srv/server.js"], env: { ELECTRON_RUN_AS_NODE: "1" } },
    ]);
  });

  it("only the cabinet connector declares cabinet access, and the flag survives the JSON sent to the backend", () => {
    const root = mkdtempSync(join(tmpdir(), "praxia-mcp-curated-"));
    try {
      // Emplacements de l'app construite : mcp-legal/server.js et mcp-cabinet/dist/server.js.
      mkdirSync(join(root, "mcp-legal"), { recursive: true });
      writeFileSync(join(root, "mcp-legal", "server.js"), "");
      mkdirSync(join(root, "mcp-cabinet", "dist"), { recursive: true });
      writeFileSync(join(root, "mcp-cabinet", "dist", "server.js"), "");
      const connectors = curatedConnectors({ isPackaged: true, resourcesPath: root, appRoot: root });
      const servers = resolveEnabledServers({ version: 1, enabled: ["legal-deadlines", "cabinet-data"] }, connectors);
      const sent = JSON.parse(JSON.stringify(servers)) as Array<{ args: string[]; cabinetAccess?: boolean }>;
      const legal = sent.find((s) => s.args[0]?.includes("mcp-legal"));
      const cabinet = sent.find((s) => s.args[0]?.includes("mcp-cabinet"));
      // Le calcul d'échéances travaille hors ligne : il ne doit jamais recevoir la clé de la base.
      expect(legal).toBeDefined();
      expect(legal?.cabinetAccess).toBeUndefined();
      expect(cabinet?.cabinetAccess).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("resolveEnabledServers returns [] when nothing is enabled", () => {
    expect(resolveEnabledServers({ version: 1, enabled: [] }, [legalConnector])).toEqual([]);
  });

  it("resolveEnabledServers drops unknown ids (never trusts stored ids blindly)", () => {
    const servers = resolveEnabledServers({ version: 1, enabled: ["nope", "legal-deadlines"] }, [legalConnector]);
    expect(servers).toHaveLength(1);
    expect(servers[0].command).toBe("/bin/electron");
  });

  it("resolveEnabledServers skips a connector whose build is absent (resolve → null)", () => {
    expect(resolveEnabledServers({ version: 1, enabled: ["ghost"] }, [unavailableConnector])).toEqual([]);
  });
});
