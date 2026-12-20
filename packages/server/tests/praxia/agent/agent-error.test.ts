import { describe, it, expect, vi } from "vitest";
import { AGENT_ERROR_MESSAGES, classifyAgentError, agentErrorText, agentErrorMessage, redactKeys } from "../../../src/api/v1/praxia/agent/agent-error";

describe("classifyAgentError", () => {
  it.each([
    [new Error("model 'gemma4:e4b' not found"), "model_missing"],
    [new Error("Cannot connect to API: connect ECONNREFUSED 127.0.0.1:11434"), "ai_unreachable"],
    [
      Object.assign(new Error("Invalid prompt: The messages do not match the ModelMessage[] schema."), {
        name: "AI_InvalidPromptError",
      }),
      "conversation_invalid",
    ],
    [Object.assign(new Error("aborted"), { name: "AbortError" }), "timeout"],
    [new Error("boom"), "unknown"],
  ])("classe %s en %s", (err, code) => expect(classifyAgentError(err)).toBe(code));

  it("le texte d'erreur ne contient ni nom de modèle ni 'Ollama'", () => {
    const t = agentErrorText(new Error("model 'gemma4:e4b' not found"));
    expect(t).not.toMatch(/gemma|ollama/i);
    expect((JSON.parse(t) as { message: string }).message).toBe(
      "L'assistant ne peut pas répondre : le modèle d'IA choisi n'est pas installé sur ce Mac.",
    );
  });
});

describe("journalisation de l'erreur d'origine", () => {
  it("agentErrorText et agentErrorMessage loguent l'erreur brute côté serveur", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    agentErrorText(new Error("boom"));
    agentErrorMessage(new Error("kaboom"));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(String(spy.mock.calls[0]?.[1])).toContain("boom");
    expect(String(spy.mock.calls[1]?.[1])).toContain("kaboom");
    spy.mockRestore();
  });
});

describe("erreurs du modèle en ligne (OpenRouter)", () => {
  const apiError = (statusCode: number, message: string) =>
    Object.assign(new Error(message), {
      name: "AI_APICallError",
      statusCode,
      url: "https://openrouter.ai/api/v1/chat/completions",
    });

  it.each([
    [apiError(401, "No auth credentials found"), "online_key_invalid"],
    [apiError(403, "Key disabled"), "online_key_invalid"],
    [apiError(402, "Insufficient credits"), "online_credit"],
    [apiError(429, "Rate limit exceeded"), "online_rate_limited"],
    [
      Object.assign(new Error("Cannot connect to API: fetch failed"), {
        name: "AI_APICallError",
        url: "https://openrouter.ai/api/v1/chat/completions",
      }),
      "online_unreachable",
    ],
    [Object.assign(new Error("Modèle en ligne : HTTP 402"), { statusCode: 402 }), "online_credit"],
  ])("classe %s en %s", (err, code) => expect(classifyAgentError(err)).toBe(code));

  it("message français avec l'action vers Réglages › Modèle IA", () => {
    const t = JSON.parse(agentErrorText(apiError(401, "No auth credentials found"))) as { message: string };
    expect(t.message).toContain("Réglages › Modèle IA");
  });

  it("ne journalise jamais une clé OpenRouter présente dans le message d'origine", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    agentErrorText(apiError(401, "Invalid key sk-or-v1-FAKEFAKEFAKE0000abcd"));
    expect(String(spy.mock.calls[0]?.[1])).not.toContain("sk-or-v1-FAKEFAKEFAKE0000abcd");
    spy.mockRestore();
  });
});

describe("lot 5 I-1 : coupure réseau selon le moteur réellement utilisé", () => {
  const netErr = () => new Error("fetch failed");

  it("moteur local : formulation « ce Mac » conservée", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(classifyAgentError(netErr())).toBe("ai_unreachable");
    expect(classifyAgentError(netErr(), { online: false })).toBe("ai_unreachable");
    expect(agentErrorMessage(netErr(), { online: false })).toBe(
      "L'assistant ne peut pas répondre : le moteur d'IA de ce Mac ne s'est pas lancé.",
    );
  });

  it("moteur en ligne : « modèle en ligne injoignable », connexion internet et clé, aucune panne de « ce Mac »", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(classifyAgentError(netErr(), { online: true })).toBe("online_unreachable");
    const msg = agentErrorMessage(netErr(), { online: true });
    expect(msg).toBe(
      "Le modèle en ligne est injoignable. Vérifiez la connexion internet et votre clé dans Réglages › Modèle IA, ou repassez au modèle local.",
    );
    expect(msg).not.toMatch(/moteur d'IA de ce Mac|relancez Praxia/);
    expect(JSON.parse(agentErrorText(netErr(), { online: true }))).toEqual({ code: "online_unreachable", message: msg });
  });
});

describe("T12 : envoi en ligne refusé faute de pseudonymisation", () => {
  it("classe OnlinePseudonymizationError à part, jamais en « injoignable »", async () => {
    const { OnlinePseudonymizationError } = await import("../../../src/llm/online-pseudonymizer.js");
    const err = new OnlinePseudonymizationError("detector_unavailable");
    expect(classifyAgentError(err, { online: true })).toBe("online_pii_refused");
    expect(classifyAgentError(Object.assign(new Error("wrap"), { cause: err }), { online: true })).toBe("online_pii_refused");
    expect(AGENT_ERROR_MESSAGES.online_pii_refused).toMatch(/données personnelles|données client/u);
  });

  it("hôte hors liste fixe : code dédié, jamais le message de pseudonymisation", async () => {
    const { OnlinePseudonymizationError } = await import("../../../src/llm/online-pseudonymizer.js");
    const err = new OnlinePseudonymizationError("host_not_allowed");
    expect(classifyAgentError(err, { online: true })).toBe("online_host_not_allowed");
    expect(classifyAgentError(Object.assign(new Error("wrap"), { cause: err }), { online: true })).toBe("online_host_not_allowed");
    expect(AGENT_ERROR_MESSAGES.online_host_not_allowed).toBe("Adresse du fournisseur non autorisée par Praxia : rien n'a été envoyé.");
  });
});

describe("moteur 2 : erreurs des fournisseurs en ligne classées par hôte (ONLINE_LLM_HOSTS)", () => {
  const apiError = (url: string, statusCode: number, message = "provider says no") =>
    Object.assign(new Error(message), { name: "AI_APICallError", statusCode, url });

  it.each([
    ["mistral", "https://api.eu.mistral.ai/v1/chat/completions"],
    ["openrouter", "https://openrouter.ai/api/v1/chat/completions"],
    ["openrouter UE", "https://eu.openrouter.ai/api/v1/chat/completions"],
    ["scaleway", "https://api.scaleway.ai/v1/chat/completions"],
    ["ovhcloud", "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions"],
    ["openai", "https://api.openai.com/v1/chat/completions"],
  ])("%s : 401, 402, 429 classés en ligne", (_name, url) => {
    expect(classifyAgentError(apiError(url, 401))).toBe("online_key_invalid");
    expect(classifyAgentError(apiError(url, 402))).toBe("online_credit");
    expect(classifyAgentError(apiError(url, 429))).toBe("online_rate_limited");
  });

  it("hôte hors liste (ou sous-domaine piégé) : pas classé en ligne", () => {
    for (const url of ["https://evil.test/v1/chat/completions", "https://api.openai.com.evil.test/v1", "http://api.openai.com/v1"]) {
      expect(classifyAgentError(apiError(url, 401))).toBe("unknown");
    }
  });

  it("les messages en ligne ne nomment plus OpenRouter (tous les fournisseurs)", () => {
    expect(AGENT_ERROR_MESSAGES.online_key_invalid).not.toMatch(/OpenRouter/);
    expect(AGENT_ERROR_MESSAGES.online_credit).not.toMatch(/OpenRouter/);
  });
});

describe("moteur 2 : journal sans message du fournisseur ni clé", () => {
  it("erreur HTTP en ligne : seul le statut est journalisé, jamais le message du fournisseur", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = Object.assign(new Error("Incorrect API key provided: sk-proj-****************************abcd. You can find…"), {
      name: "AI_APICallError",
      statusCode: 401,
      url: "https://api.openai.com/v1/chat/completions",
    });
    agentErrorText(err);
    const logged = spy.mock.calls.map((c) => c.map(String).join(" ")).join("\n");
    expect(logged).toContain("HTTP 401");
    expect(logged).not.toContain("Incorrect API key");
    expect(logged).not.toContain("sk-proj");
    spy.mockRestore();
  });

  it("redactKeys masque toute clé sk-… (OpenAI, projet, masquée par étoiles, OpenRouter)", () => {
    for (const key of ["sk-proj-****************************abcd", "sk-abcdefgh12345678", "sk-or-v1-FAKEFAKEFAKE0000abcd", "sk-svcacct-FAKE_FAKE-0000"]) {
      expect(redactKeys(`clé ${key} refusée`)).not.toContain(key);
    }
    expect(redactKeys("sk-court")).toBe("sk-court");
  });
});
