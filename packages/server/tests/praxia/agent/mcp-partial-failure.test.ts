import { describe, it, expect, vi, beforeEach } from "vitest";

// Échec PARTIEL du chargement MCP (A6) : si le serveur N échoue à se lancer, les
// clients déjà créés (1..N-1) doivent être fermés (pas de processus stdio orphelin),
// puis l'erreur propagée. createMCPClient est mocké : aucun vrai spawn.
const { createMCPClientMock } = vi.hoisted(() => ({ createMCPClientMock: vi.fn() }));
vi.mock("@ai-sdk/mcp", () => ({ createMCPClient: createMCPClientMock }));

import { loadMcpTools } from "../../../src/api/v1/praxia/agent/mcp";

interface FakeClient {
  tools: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

function fakeClient(tools: Record<string, unknown> = {}): FakeClient {
  return {
    tools: vi.fn(() => Promise.resolve(tools)),
    close: vi.fn((): Promise<void> => Promise.resolve()),
  };
}

const SERVERS = [
  { command: "node", args: ["one.js"] },
  { command: "node", args: ["two.js"] },
];

beforeEach(() => {
  createMCPClientMock.mockReset();
});

describe("loadMcpTools — échec partiel", () => {
  it("le serveur 2 échoue au spawn → client 1 fermé + erreur propagée", async () => {
    const c1 = fakeClient({ a: {} });
    createMCPClientMock.mockResolvedValueOnce(c1).mockRejectedValueOnce(new Error("spawn fail"));

    await expect(loadMcpTools(SERVERS)).rejects.toThrow("spawn fail");
    expect(c1.close).toHaveBeenCalledTimes(1);
  });

  it("tools() échoue après le spawn → TOUS les clients fermés + erreur propagée", async () => {
    const c1 = fakeClient({ a: {} });
    const c2 = fakeClient();
    c2.tools.mockRejectedValue(new Error("tools fail"));
    createMCPClientMock.mockResolvedValueOnce(c1).mockResolvedValueOnce(c2);

    await expect(loadMcpTools(SERVERS)).rejects.toThrow("tools fail");
    expect(c1.close).toHaveBeenCalledTimes(1);
    expect(c2.close).toHaveBeenCalledTimes(1);
  });

  it("tout réussit → outils agrégés, close ferme tous les clients", async () => {
    const c1 = fakeClient({ a: {} });
    const c2 = fakeClient({ b: {} });
    createMCPClientMock.mockResolvedValueOnce(c1).mockResolvedValueOnce(c2);

    const { tools, close } = await loadMcpTools(SERVERS);
    expect(Object.keys(tools).sort()).toEqual(["a", "b"]);
    await close();
    expect(c1.close).toHaveBeenCalledTimes(1);
    expect(c2.close).toHaveBeenCalledTimes(1);
  });
});
