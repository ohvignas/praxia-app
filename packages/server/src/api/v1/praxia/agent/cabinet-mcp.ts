import type { ToolSet } from "ai";

/** L'agent préfère MCP pour la recherche/lecture email (opt-out via PRAXIA_AGENT_MCP_CABINET=0). */
export function agentPrefersMcpCabinetEmail(): boolean {
  return process.env.PRAXIA_AGENT_MCP_CABINET !== "0";
}

export function cabinetMcpProvidesEmailTools(tools: ToolSet): boolean {
  return "chercher_emails" in tools || "search_emails" in tools;
}

export function cabinetEmailViaMcp(tools: ToolSet): boolean {
  return agentPrefersMcpCabinetEmail() && cabinetMcpProvidesEmailTools(tools);
}

export function cabinetEmailUnavailableNote(hasMailStore: boolean): string | null {
  if (!hasMailStore || !agentPrefersMcpCabinetEmail()) return null;
  return (
    "\n\n⚠️ Les emails ne sont pas accessibles via l'agent : activez le connecteur MCP " +
    "« Données cabinet » (menu + de l'assistant) puis relancez la conversation."
  );
}
