import { describe, it, expect } from "vitest";
import { describeGenerationError, parseAgentError } from "../agent-error";

describe("parseAgentError", () => {
  it("lit le code et ajoute le conseil", () => {
    const r = parseAgentError(JSON.stringify({ code: "timeout", message: "m" }));
    expect(r).toEqual({ code: "timeout", message: "m", advice: "Cliquez sur « Réessayer »." });
  });
  it("réponse vide (no_answer) : message français et « Réessayer »", () => {
    const r = parseAgentError(JSON.stringify({ code: "no_answer", message: "L'assistant n'a pas formulé de réponse." }));
    expect(r).toEqual({
      code: "no_answer",
      message: "L'assistant n'a pas formulé de réponse.",
      advice: "Cliquez sur « Réessayer ».",
    });
  });
  it("lot d4 : messages en ligne génériques, aucun ne nomme OpenRouter", () => {
    const key = parseAgentError(JSON.stringify({ code: "online_key_invalid" }));
    expect(key.message).toBe("Le modèle en ligne a refusé votre clé.");
    const credit = parseAgentError(JSON.stringify({ code: "online_credit" }));
    expect(credit.message).toBe("Le crédit de votre compte chez le fournisseur du modèle en ligne est épuisé.");
    expect(credit.advice).toBe("Rechargez-le chez ce fournisseur, ou repassez au modèle local dans Réglages › Modèle IA.");
    for (const code of ["online_key_invalid", "online_credit", "online_rate_limited", "online_unreachable", "online_host_not_allowed"]) {
      const r = parseAgentError(JSON.stringify({ code }));
      expect(`${r.message} ${r.advice}`, code).not.toMatch(/openrouter/i);
    }
  });
  it("clé refusée : conseil vers Réglages › Modèle IA", () => {
    const r = parseAgentError(JSON.stringify({ code: "online_key_invalid" }));
    expect(r.code).toBe("online_key_invalid");
    expect(r.advice).toContain("Réglages › Modèle IA");
  });
  it("envoi en ligne refusé faute de pseudonymisation (T12) : code reconnu, pas « unknown »", () => {
    const r = parseAgentError(JSON.stringify({ code: "online_pii_refused" }));
    expect(r.code).toBe("online_pii_refused");
    expect(r.message).toContain("Rien n'a été envoyé");
    expect(r.advice).toContain("Réglages › Modèle IA");
  });
  it("hôte du fournisseur hors liste fixe : code reconnu, message dédié", () => {
    const r = parseAgentError(JSON.stringify({ code: "online_host_not_allowed" }));
    expect(r.code).toBe("online_host_not_allowed");
    expect(r.message).toBe("Adresse du fournisseur non autorisée par Praxia : rien n'a été envoyé.");
    expect(r.advice).toContain("Réglages › Modèle IA");
  });
  it("détecteur absent (T12) : message dédié et action vers le modèle local", () => {
    const r = parseAgentError(JSON.stringify({ code: "online_pii_detector_missing" }));
    expect(r.code).toBe("online_pii_detector_missing");
    expect(r.message).toContain("pas installé");
    expect(r.advice).toContain("modèle local");
  });
  it("détecteur en téléchargement (T12) : avancement du serveur affiché, conseil de réessayer", () => {
    const r = parseAgentError(
      JSON.stringify({ code: "online_pii_detector_downloading", message: "Rien n'a été envoyé … 42 % reçus" }),
    );
    expect(r.code).toBe("online_pii_detector_downloading");
    expect(r.message).toContain("42 %");
    expect(r.advice).toContain("Réessayer");
  });
  it("description d'outil avec donnée personnelle : message du serveur (outil nommé) et conseil", () => {
    const r = parseAgentError(JSON.stringify({ code: "online_pii_tool_description", message: "… l'outil « mcp_crm » …" }));
    expect(r.code).toBe("online_pii_tool_description");
    expect(r.message).toContain("mcp_crm");
    expect(r.advice).toContain("MCP");
  });
  it("pseudonymisation trop longue : code et conseil dédiés", () => {
    const r = parseAgentError(JSON.stringify({ code: "online_pii_timeout", message: "trop long" }));
    expect(r.code).toBe("online_pii_timeout");
    expect(r.advice).toContain("document plus court");
  });
  it("une chaîne non JSON donne unknown", () => {
    expect(parseAgentError("Cannot connect to API").code).toBe("unknown");
  });
});

describe("describeGenerationError", () => {
  it("garde le message français reçu quand il n'y a pas de code", () => {
    expect(describeGenerationError(new Error("L'assistant a mis trop de temps à répondre.")).message).toBe(
      "L'assistant a mis trop de temps à répondre.",
    );
  });
  it("code connu : message et conseil associés", () => {
    const d = describeGenerationError(new Error(JSON.stringify({ code: "model_missing" })));
    expect(d.code).toBe("model_missing");
    expect(d.advice).toMatch(/Réglages/);
  });
  it("ne montre jamais le message technique d'une erreur inconnue", () => {
    for (const raw of ["500 Internal Server Error for /v1/agent/stream", "Failed to fetch", "Cannot read properties of undefined"]) {
      const d = describeGenerationError(new Error(raw));
      expect(d.code).toBe("unknown");
      expect(d.message).toBe("L'assistant n'a pas pu répondre.");
    }
  });
});
