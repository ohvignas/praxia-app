// T12 — intégration au niveau du PROCESSUS BACKEND : aucun faux détecteur, aucun mock.
// Le backend tourne dans un processus séparé du principal Electron ; il doit enregistrer
// lui-même GLiNER (bootstrap réel `registerBackendGlinerDetector`) et refuser l'envoi si
// le détecteur ne tourne pas. Sur main 5c84ed90, ces deux phrases FICTIVES partaient en
// clair, vers le serveur juridique (ok:true, removedCount:0) comme vers OpenRouter.
//
// Le dossier du modèle pointe vers un répertoire vide : le vrai `GlinerDetectorImpl`
// échoue à la vérification, ce qui doit produire un REFUS (jamais de repli regex).
// Avec le vrai modèle installé, les mêmes envois partent masqués.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { generateText } from "ai";
import { setGlinerDetector } from "@praxia/pii-detector";
import { registerBackendGlinerDetector } from "../src/pii-bootstrap.js";
import { prepareLegalQuery } from "../src/legal-remote/prepare-query.js";
import { createAgentModel } from "../src/api/v1/praxia/agent/model.js";
import { OPENROUTER_BASE_URL } from "../src/llm/openrouter.js";

const PHRASES = [
  "paul lemarchand conteste son licenciement pour faute grave",
  "Lemarchand a signé une rupture conventionnelle, quel délai de rétractation ?",
];

let emptyModelDir: string;

beforeAll(() => {
  emptyModelDir = mkdtempSync(join(tmpdir(), "praxia-gliner-absent-"));
  // Aucun téléchargement réel dans ce test (le modèle reste absent).
  registerBackendGlinerDetector({ modelDir: emptyModelDir, download: false });
});

afterAll(() => {
  setGlinerDetector(null);
  rmSync(emptyModelDir, { recursive: true, force: true });
});

describe("processus backend — rien ne part en clair", () => {
  it.each(PHRASES)("serveur juridique : %s", async (phrase) => {
    const res = await prepareLegalQuery(phrase);
    if (res.ok) expect(res.query.toLowerCase()).not.toContain("lemarchand");
    // Modèle absent de ce processus ⇒ refus explicite, pas de repli regex.
    expect(res).toMatchObject({ ok: false, reason: "detector_unavailable" });
  });

  it.each(PHRASES)("OpenRouter (agent) : %s", async (phrase) => {
    const bodies: string[] = [];
    const fetchImpl = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(typeof init?.body === "string" ? init.body : "");
      return Promise.resolve(
        new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    const model = createAgentModel({ kind: "online", providerId: "openrouter", baseUrl: OPENROUTER_BASE_URL, apiKey: "sk-or-v1-FAKE", modelId: "qwen/qwen3.8-27b", fetch: fetchImpl });
    await generateText({ model, prompt: phrase, maxRetries: 0 }).catch(() => undefined);
    for (const b of bodies) expect(b.toLowerCase()).not.toContain("lemarchand");
    // Modèle absent de ce processus ⇒ aucun appel réseau.
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
