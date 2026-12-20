import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import {
  generateMcpExternalToken,
  loadMcpExternalAccess,
  revokeMcpExternalToken,
  setMcpExternalSseEnabled,
} from "../../../src/api/v1/praxia/mcp-cabinet/external-access-store.js";
import {
  buildMcpExternalAccessInfo,
  handleGenerateMcpExternalToken,
  handleGetMcpExternalAccess,
} from "../../../src/api/v1/praxia/mcp-cabinet/settings-handlers.js";

describe("mcp external access store", () => {
  let dir: string;
  let configPath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "praxia-mcp-store-"));
    configPath = join(dir, "mcp-external-access.json");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("generateMcpExternalToken persists token and enables sse", () => {
    const { token, settings } = generateMcpExternalToken(configPath);
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(settings.sseEnabled).toBe(true);
    expect(settings.token).toBe(token);

    const reloaded = loadMcpExternalAccess(configPath);
    expect(reloaded.token).toBe(token);
    expect(reloaded.sseEnabled).toBe(true);
  });

  it("revokeMcpExternalToken clears token and disables sse", () => {
    generateMcpExternalToken(configPath);
    revokeMcpExternalToken(configPath);
    const reloaded = loadMcpExternalAccess(configPath);
    expect(reloaded.token).toBeNull();
    expect(reloaded.sseEnabled).toBe(false);
  });

  it("setMcpExternalSseEnabled toggles flag", () => {
    generateMcpExternalToken(configPath);
    setMcpExternalSseEnabled(false, configPath);
    expect(loadMcpExternalAccess(configPath).sseEnabled).toBe(false);
  });
});

describe("mcp external access settings handlers", () => {
  const ctx = { requireAuth: false } as const;

  beforeEach(() => {
    process.env.PRAXIA_MCP_EXTERNAL_ACCESS_FILE = join(
      mkdtempSync(join(tmpdir(), "praxia-mcp-handlers-")),
      "mcp-external-access.json",
    );
    process.env.PRAXIA_DB_KEY = "a".repeat(64);
    process.env.PRAXIA_DATA_DIR = mkdtempSync(join(tmpdir(), "praxia-mcp-data-"));
  });

  it("buildMcpExternalAccessInfo exposes anonymizeEgress", () => {
    const info = buildMcpExternalAccessInfo();
    expect(info.anonymizeEgress).toBe(true);
    expect(info.unlocked).toBe(true);
  });

  it("handleGetMcpExternalAccess returns info", async () => {
    const out = await handleGetMcpExternalAccess("demo", ctx as never);
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.body.anonymizeEgress).toBe(true);
      expect(out.body.sseUrl).toContain("/v1/mcp/cabinet");
    }
  });

  it("handleGenerateMcpExternalToken returns token and cursor config", async () => {
    const out = await handleGenerateMcpExternalToken("demo", ctx as never);
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.body.token.length).toBeGreaterThanOrEqual(32);
      expect(out.body.cursorConfig).toContain("praxia-cabinet");
      expect(out.body.info.hasToken).toBe(true);
    }
  });
});
