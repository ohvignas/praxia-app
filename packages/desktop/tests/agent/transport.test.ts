import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  agentTransportConfig,
  isDeadResumeResponse,
  resumeStorageKey,
} from "../../renderer/lib/agent/transport";
import { useCapabilities } from "../../renderer/lib/agent/capabilities-store";
import { useStopOutcomes } from "../../renderer/lib/agent/stop-outcomes-store";

/** Stockage resumable factice (interface ResumableClientStorage). */
function makeStorage() {
  return { getStreamId: () => null, setStreamId: vi.fn(), clear: vi.fn() };
}

describe("agentTransportConfig", () => {
  beforeEach(() => useCapabilities.getState().reset());

  it("cible /v1/agent/chat avec le bearer ; body() ne porte que les capacités sans caseId", () => {
    const c = agentTransportConfig({ baseUrl: "http://localhost:3001", token: "demo" }, makeStorage());
    expect(c.api).toBe("http://localhost:3001/v1/agent/chat");
    expect(c.headers.Authorization).toBe("Bearer demo");
    expect(c.body?.()).toEqual({
      capabilities: { webSearch: false, deepResearch: false, agentId: null, competenceId: null },
    });
  });

  it("body() ajoute caseId quand fourni, à côté des capacités", () => {
    const c = agentTransportConfig({ baseUrl: "http://x", token: "k" }, makeStorage(), { caseId: "c1" });
    expect(c.body?.()).toEqual({
      caseId: "c1",
      capabilities: { webSearch: false, deepResearch: false, agentId: null, competenceId: null },
    });
  });

  it("body() relit l'état frais des capacités à chaque appel (réactif)", () => {
    const c = agentTransportConfig({ baseUrl: "http://x", token: "k" }, makeStorage());
    useCapabilities.getState().toggle("webSearch");
    expect(c.body?.()).toMatchObject({ capabilities: { webSearch: true } });
  });

  it("configure la reprise (resumable) : storage fourni + resumeApi avec l'id (jamais le token)", () => {
    const storage = makeStorage();
    const c = agentTransportConfig({ baseUrl: "http://x", token: "secret" }, storage, { caseId: "c1" });
    expect(c.resumable.storage).toBe(storage);
    const url =
      typeof c.resumable.resumeApi === "function" ? c.resumable.resumeApi("sid-1") : c.resumable.resumeApi;
    expect(url).toContain("/v1/agent/chat/resume");
    expect(url).toContain("streamId=sid-1");
    expect(url).not.toContain("secret"); // le token ne voyage JAMAIS dans l'URL
  });

  it("body() porte praxia_jurisdiction_id (chat bibliothèque, sans dossier)", () => {
    const c = agentTransportConfig({ baseUrl: "http://x", token: "k" }, makeStorage(), { jurisdictionId: "FR" });
    expect(c.body?.()).toEqual({
      praxia_jurisdiction_id: "FR",
      capabilities: { webSearch: false, deepResearch: false, agentId: null, competenceId: null },
    });
  });

  it("body() : le dossier l'emporte — pas de praxia_jurisdiction_id quand caseId est fourni", () => {
    const c = agentTransportConfig({ baseUrl: "http://x", token: "k" }, makeStorage(), {
      caseId: "c1",
      jurisdictionId: "FR",
    });
    const body = c.body?.();
    expect(body).toMatchObject({ caseId: "c1" });
    expect(body).not.toHaveProperty("praxia_jurisdiction_id");
  });

  it("fetch nettoie l'id resumable quand une REPRISE renvoie un stream mort (204)", async () => {
    const storage = makeStorage();
    const realFetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }));
    const c = agentTransportConfig({ baseUrl: "http://x", token: "k" }, storage, { caseId: "c1" });
    await c.fetch("http://x/v1/agent/chat/resume?streamId=sid-1");
    expect(storage.clear).toHaveBeenCalledTimes(1);
    realFetch.mockRestore();
  });

  it("fetch NE nettoie PAS sur une réponse /chat normale (pas une reprise)", async () => {
    const storage = makeStorage();
    const realFetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("data", { status: 200 }));
    const c = agentTransportConfig({ baseUrl: "http://x", token: "k" }, storage, { caseId: "c1" });
    await c.fetch("http://x/v1/agent/chat");
    expect(storage.clear).not.toHaveBeenCalled();
    realFetch.mockRestore();
  });
});

describe("« Arrêter » coupe le tour côté serveur", () => {
  it("fetch annulé après la réponse : POST /v1/agent/chat/stop avec l'id du flux et le bearer", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      calls.push({ url, ...(init ? { init } : {}) });
      return Promise.resolve(new Response("data: x\n\n", { status: 200, headers: { "x-resumable-stream-id": "s:3:99" } }));
    }));
    const c = agentTransportConfig({ baseUrl: "http://x", token: "k" }, makeStorage());
    const controller = new AbortController();
    await c.fetch("http://x/v1/agent/chat", { method: "POST", signal: controller.signal });
    expect(calls).toHaveLength(1);
    controller.abort();
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.url).toBe("http://x/v1/agent/chat/stop");
    expect(calls[1]!.init?.method).toBe("POST");
    expect(JSON.parse(String(calls[1]!.init?.body))).toEqual({ streamId: "s:3:99" });
    expect((calls[1]!.init?.headers as Record<string, string>).Authorization).toBe("Bearer k");
    vi.unstubAllGlobals();
  });

  it("une reprise annulée arrête le tour repris ; fin normale : aucun arrêt envoyé", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      calls.push(url);
      return Promise.resolve(new Response("data: x\n\n", { status: 200 }));
    }));
    const c = agentTransportConfig({ baseUrl: "http://x", token: "k" }, makeStorage());
    const resumed = new AbortController();
    await c.fetch("http://x/v1/agent/chat/resume?streamId=s%3A1%3A2", { signal: resumed.signal });
    resumed.abort();
    await vi.waitFor(() => expect(calls).toContain("http://x/v1/agent/chat/stop"));
    const untouched = new AbortController();
    await c.fetch("http://x/v1/agent/chat", { method: "POST", signal: untouched.signal });
    expect(calls.filter((u) => u.endsWith("/stop"))).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});

describe("« Arrêter » : issue réelle des actions déjà lancées", () => {
  beforeEach(() => useStopOutcomes.getState().reset());

  it("lit la réponse de /stop et retient l'issue de chaque action par toolCallId", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) =>
      Promise.resolve(
        url.endsWith("/stop")
          ? Response.json({
              stopped: true,
              finishedActions: 1,
              actions: [
                { toolCallId: "w1", toolName: "creer_dossier", outcome: "succeeded" },
                { toolCallId: "w2", toolName: "creer_document", outcome: "failed" },
                { toolCallId: "w3", toolName: "envoyer_email", outcome: "running" },
                { toolCallId: "w4", toolName: "x", outcome: "inventé" },
              ],
            })
          : new Response("data: x\n\n", { status: 200, headers: { "x-resumable-stream-id": "s:3:99" } }),
      ),
    ));
    const c = agentTransportConfig({ baseUrl: "http://x", token: "k" }, makeStorage());
    const controller = new AbortController();
    await c.fetch("http://x/v1/agent/chat", { method: "POST", signal: controller.signal });
    controller.abort();
    await vi.waitFor(() => expect(useStopOutcomes.getState().byToolCall.w1).toBe("succeeded"));
    expect(useStopOutcomes.getState().byToolCall).toEqual({ w1: "succeeded", w2: "failed", w3: "running" });
    vi.unstubAllGlobals();
  });

  it("réponse de /stop illisible ou refusée : aucune issue retenue (la carte reste neutre)", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) =>
      Promise.resolve(
        url.endsWith("/stop")
          ? new Response("oups", { status: 404 })
          : new Response("data: x\n\n", { status: 200, headers: { "x-resumable-stream-id": "s:3:99" } }),
      ),
    ));
    const c = agentTransportConfig({ baseUrl: "http://x", token: "k" }, makeStorage());
    const controller = new AbortController();
    await c.fetch("http://x/v1/agent/chat", { method: "POST", signal: controller.signal });
    controller.abort();
    await new Promise((r) => setTimeout(r, 20));
    expect(useStopOutcomes.getState().byToolCall).toEqual({});
    vi.unstubAllGlobals();
  });
});

describe("isDeadResumeResponse", () => {
  it("vrai pour une reprise 204 ou sans corps", () => {
    expect(isDeadResumeResponse("http://x/v1/agent/chat/resume?streamId=s", 204, false)).toBe(true);
    expect(isDeadResumeResponse("http://x/v1/agent/chat/resume?streamId=s", 200, false)).toBe(true);
  });
  it("vrai pour une reprise refusée (404 : tour inconnu ou d'un autre utilisateur), même avec un corps", () => {
    expect(isDeadResumeResponse("http://x/v1/agent/chat/resume?streamId=s", 404, true)).toBe(true);
  });
  it("faux pour une reprise LIVE (200 + corps)", () => {
    expect(isDeadResumeResponse("http://x/v1/agent/chat/resume?streamId=s", 200, true)).toBe(false);
  });
  it("faux pour une requête /chat normale (pas une reprise)", () => {
    expect(isDeadResumeResponse("http://x/v1/agent/chat", 204, false)).toBe(false);
  });
});

describe("resumeStorageKey", () => {
  it("scopée par dossier, repli cabinet", () => {
    expect(resumeStorageKey("c1")).toBe("praxia.agent.resume.c1");
    expect(resumeStorageKey()).toBe("praxia.agent.resume.cabinet");
  });
});
