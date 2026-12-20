import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import {
  generateMcpExternalToken,
  loadMcpExternalAccess,
  revokeMcpExternalToken,
  setMcpExternalSseEnabled,
} from "../electron/mcp-external-access.js";
import { registerMcpExternalAccessIpc } from "../electron/mcp-external-info.js";

describe("mcp-external-access", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "praxia-mcp-ext-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("generate → token + sseEnabled", () => {
    const { token, settings } = generateMcpExternalToken(dir);
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(settings.sseEnabled).toBe(true);
    expect(loadMcpExternalAccess(dir).token).toBe(token);
  });

  it("revoke clears token and disables sse", () => {
    generateMcpExternalToken(dir);
    revokeMcpExternalToken(dir);
    const s = loadMcpExternalAccess(dir);
    expect(s.token).toBeNull();
    expect(s.sseEnabled).toBe(false);
  });

  it("set sse requires existing token in file when enabling manually", () => {
    writeFileSync(
      join(dir, "mcp-external-access.json"),
      JSON.stringify({ version: 1, sseEnabled: false, token: "a".repeat(40), tokenCreatedAt: null }),
      { mode: 0o600 },
    );
    setMcpExternalSseEnabled(dir, true);
    expect(loadMcpExternalAccess(dir).sseEnabled).toBe(true);
  });
});

describe("accès externe : aucune clé de la base dans un fichier tiers (C6)", () => {
  it("aucun gestionnaire IPC ne rend une configuration contenant PRAXIA_DB_KEY", async () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-mcp-ext-"));
    try {
      const handlers = new Map<string, (...args: unknown[]) => unknown>();
      registerMcpExternalAccessIpc(
        { handle: (channel, fn) => void handlers.set(channel, fn as (...args: unknown[]) => unknown) },
        {
          getConfigDir: () => dir,
          getBackendPort: () => 4000,
          isUnlocked: () => true,
          getDataDir: () => dir,
          connectorOpts: { isPackaged: false, resourcesPath: dir, appRoot: dir },
        },
      );
      expect(handlers.has("praxia:mcp-get-cursor-stdio-config")).toBe(false);
      for (const [channel, fn] of handlers) {
        const out = JSON.stringify(await fn({}, {}));
        expect(out, channel).not.toContain("PRAXIA_DB_KEY");
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("le pont n'expose plus getCursorStdioConfig", () => {
    for (const file of ["../electron/preload.ts", "../renderer/praxia-bridge.d.ts"]) {
      const src = readFileSync(join(__dirname, file), "utf8");
      expect(src, file).not.toContain("getCursorStdioConfig");
      expect(src, file).not.toContain("mcp-get-cursor-stdio-config");
    }
  });
});
