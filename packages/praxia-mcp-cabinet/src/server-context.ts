/** Contexte runtime du serveur MCP cabinet (stdio vs HTTP externe). */
let anonymizeEgress = false;

export function setCabinetMcpAnonymizeEgress(on: boolean): void {
  anonymizeEgress = on;
}

export function cabinetMcpAnonymizeEgress(): boolean {
  return anonymizeEgress;
}
