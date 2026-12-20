import { describe, it, expect, afterEach } from "vitest";
import {
  agentPrefersMcpCabinetEmail,
  cabinetEmailUnavailableNote,
  cabinetEmailViaMcp,
  cabinetMcpProvidesEmailTools,
} from "../../../src/api/v1/praxia/agent/cabinet-mcp";

describe("cabinet-mcp helpers", () => {
  const prev = process.env.PRAXIA_AGENT_MCP_CABINET;

  afterEach(() => {
    if (prev === undefined) delete process.env.PRAXIA_AGENT_MCP_CABINET;
    else process.env.PRAXIA_AGENT_MCP_CABINET = prev;
  });

  it("cabinetMcpProvidesEmailTools détecte chercher_emails", () => {
    expect(cabinetMcpProvidesEmailTools({ chercher_emails: {} as never })).toBe(true);
    expect(cabinetMcpProvidesEmailTools({ search_emails: {} as never })).toBe(true);
    expect(cabinetMcpProvidesEmailTools({})).toBe(false);
  });

  it("cabinetEmailViaMcp false si opt-out PRAXIA_AGENT_MCP_CABINET=0", () => {
    process.env.PRAXIA_AGENT_MCP_CABINET = "0";
    expect(
      cabinetEmailViaMcp({ chercher_emails: {} as never }),
    ).toBe(false);
  });

  it("cabinetEmailUnavailableNote si mail monté sans MCP", () => {
    expect(agentPrefersMcpCabinetEmail()).toBe(true);
    expect(cabinetEmailUnavailableNote(true)).toMatch(/Données cabinet/);
    expect(cabinetEmailUnavailableNote(false)).toBeNull();
  });
});
