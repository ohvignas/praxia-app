import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import {
  isLocalhostRequest,
  validateMcpExternalBearer,
} from "../../../src/api/v1/praxia/mcp-cabinet/external-access.js";

describe("mcp-cabinet external-access", () => {
  let dir: string;
  let configPath: string;
  const token = "test-token-123456789012345678901234567890";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "praxia-mcp-auth-"));
    configPath = join(dir, "mcp-external-access.json");
    writeFileSync(
      configPath,
      JSON.stringify({ version: 1, sseEnabled: true, token, tokenCreatedAt: null }),
      { mode: 0o600 },
    );
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("validateMcpExternalBearer accepts matching Bearer", () => {
    expect(validateMcpExternalBearer(configPath, `Bearer ${token}`)).toBe(true);
  });

  it("validateMcpExternalBearer rejects wrong token", () => {
    expect(validateMcpExternalBearer(configPath, "Bearer wrong")).toBe(false);
  });

  it("validateMcpExternalBearer rejects when sse disabled", () => {
    writeFileSync(
      configPath,
      JSON.stringify({ version: 1, sseEnabled: false, token, tokenCreatedAt: null }),
    );
    expect(validateMcpExternalBearer(configPath, `Bearer ${token}`)).toBe(false);
  });

  it("isLocalhostRequest", () => {
    expect(isLocalhostRequest("127.0.0.1")).toBe(true);
    expect(isLocalhostRequest("::ffff:127.0.0.1")).toBe(true);
    expect(isLocalhostRequest("192.168.1.1")).toBe(false);
  });
});
