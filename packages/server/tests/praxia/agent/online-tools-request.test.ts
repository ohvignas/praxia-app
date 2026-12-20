// Preuve : en mode en ligne (OpenRouter), les outils de l'agent partent bien dans le corps
// de la requête, avec la politique zéro-rétention. Fetch simulé : aucun appel réseau.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { streamText, tool } from "ai";
import { z } from "zod";
import { createAgentModel } from "../../../src/api/v1/praxia/agent/model.js";
import { DEFAULT_ONLINE_MODEL_ID, OPENROUTER_BASE_URL } from "../../../src/llm/openrouter.js";
import { setGlinerDetector } from "@praxia/pii-detector";

// T12 : envoi en ligne / juridique en mode strict ⇒ un GLiNER (ici vide) doit être enregistré.
beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));


function sseResponse(): Response {
  const chunk = {
    id: "gen-1",
    object: "chat.completion.chunk",
    created: 0,
    model: "qwen/qwen3.8-27b",
    choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
  };
  const body = `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

describe("agent en ligne : outils dans la requête OpenRouter", () => {
  it("envoie la liste des outils et la politique zdr dans le corps", async () => {
    const bodies: Record<string, unknown>[] = [];
    const model = createAgentModel({
      kind: "online",
      providerId: "openrouter",
      baseUrl: OPENROUTER_BASE_URL,
      modelId: "qwen/qwen3.8-27b",
      apiKey: "sk-or-test-fictive",
      fetch: (_input, init) => {
        bodies.push(JSON.parse(init?.body as string) as Record<string, unknown>);
        return Promise.resolve(sseResponse());
      },
    });

    const result = streamText({
      model,
      prompt: "Question fictive de droit du travail.",
      tools: {
        chercher_bibliotheque_juridique: tool({
          description: "Cherche dans la bibliothèque juridique installée.",
          inputSchema: z.object({ requete: z.string() }),
          execute: () => Promise.resolve({ resultats: [] }),
        }),
      },
    });
    await result.consumeStream();

    expect(bodies).toHaveLength(1);
    const sent = bodies[0]!;
    const names = (sent.tools as { function: { name: string } }[]).map((t) => t.function.name);
    expect(names).toEqual(["chercher_bibliotheque_juridique"]);
    expect(sent.provider).toMatchObject({ zdr: true, data_collection: "deny" });
  });

  it("modèle par défaut : nom masqué avant envoi, deny et zdr toujours demandés", async () => {
    const name = "Paul Lemarchand";
    setGlinerDetector({
      detect: (text) => {
        const start = text.indexOf(name);
        return Promise.resolve(start < 0 ? [] : [{ type: "person_name", method: "gliner", value: name, start, end: start + name.length, confidence: 0.99 }]);
      },
    });
    const bodies: string[] = [];
    const model = createAgentModel({
      kind: "online",
      providerId: "openrouter",
      baseUrl: OPENROUTER_BASE_URL,
      modelId: DEFAULT_ONLINE_MODEL_ID,
      apiKey: "sk-or-test-fictive",
      fetch: (_input, init) => {
        bodies.push(init?.body as string);
        return Promise.resolve(sseResponse());
      },
    });
    await streamText({ model, prompt: `${name} a-t-il raison ?` }).consumeStream();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toContain("Lemarchand");
    expect(JSON.parse(bodies[0]!)).toMatchObject({ model: "qwen/qwen4-35b-a3b", provider: { data_collection: "deny", zdr: true } });
  });
});
