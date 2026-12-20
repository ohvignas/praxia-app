import { describe, it, expect } from "vitest";
import { writeToolsEnabled } from "../src/helpers.js";

describe("writeToolsEnabled", () => {
  it("false sans PRAXIA_MCP_CABINET_WRITE", () => {
    delete process.env.PRAXIA_MCP_CABINET_WRITE;
    expect(writeToolsEnabled()).toBe(false);
  });

  it("true quand PRAXIA_MCP_CABINET_WRITE=1", () => {
    process.env.PRAXIA_MCP_CABINET_WRITE = "1";
    expect(writeToolsEnabled()).toBe(true);
    delete process.env.PRAXIA_MCP_CABINET_WRITE;
  });
});
