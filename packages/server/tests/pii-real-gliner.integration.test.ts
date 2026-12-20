/**
 * T12 / B1 — VRAI modèle GLiNER (aucun faux détecteur) sur les deux phrases fictives.
 *
 * Nécessite le modèle local (≈ 1,2 Go chargé en mémoire) :
 *   PRAXIA_GLINER_MODEL_DIR=~/.praxia/models/gliner_multi_pii-v1 \
 *     pnpm exec vitest run --maxWorkers=1 tests/pii-real-gliner.integration.test.ts
 * Sans cette variable, ou si le modèle n'y est pas complet, le test est sauté (et le signale).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { detect, GlinerDetectorImpl, glinerModelInstalled, setGlinerDetector } from "@praxia/pii-detector";
import { prepareLegalQuery } from "../src/legal-remote/prepare-query.js";
import { withPseudonymizedFetch } from "../src/llm/online-pseudonymizer.js";
import { OPENROUTER_BASE_URL } from "../src/llm/openrouter.js";

const MODEL_DIR = process.env["PRAXIA_GLINER_MODEL_DIR"]?.trim() ?? "";
// Fichiers du manifeste présents avec la bonne taille (un dossier `onnx/` vide ne suffit pas).
const RUN = MODEL_DIR !== "" && glinerModelInstalled(MODEL_DIR);

const PHRASES = [
  "paul lemarchand conteste son licenciement pour faute grave",
  "Lemarchand a signé une rupture conventionnelle, quel délai de rétractation ?",
];

it.skipIf(RUN)("GLiNER réel SAUTÉ : PRAXIA_GLINER_MODEL_DIR absent ou modèle incomplet", () => {
  console.warn("[pii-real-gliner] SAUTÉ : modèle GLiNER non fourni");
});

describe.skipIf(!RUN)("GLiNER réel — les deux phrases fictives", () => {
  beforeAll(() => setGlinerDetector(new GlinerDetectorImpl({ modelDir: MODEL_DIR })));
  afterAll(() => setGlinerDetector(null));

  it.each(PHRASES)("détection brute (résultat réel journalisé) : %s", async (phrase) => {
    const d = await detect(phrase, { requireGliner: true });
    console.warn(
      `[pii-real-gliner] « ${phrase} » → ${JSON.stringify(d.entities.map((e) => ({ type: e.type, method: e.method, value: e.value })))}`,
    );
    expect(d.glinerRan).toBe(true);
  }, 300_000);

  it.each(PHRASES)("OpenRouter : le nom ne part pas en clair : %s", async (phrase) => {
    const bodies: string[] = [];
    const f = withPseudonymizedFetch("openrouter", (_u: string, init?: RequestInit) => {
      bodies.push(typeof init?.body === "string" ? init.body : "");
      return Promise.resolve(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    });
    const body = JSON.stringify({ model: "m", messages: [{ role: "user", content: phrase }] });
    await f(`${OPENROUTER_BASE_URL}/chat/completions`, { method: "POST", body }).catch(() => undefined);
    for (const b of bodies) expect(b.toLowerCase()).not.toContain("lemarchand");
  }, 300_000);

  it.each(PHRASES)("serveur juridique : le nom ne part pas en clair : %s", async (phrase) => {
    const res = await prepareLegalQuery(phrase);
    console.warn(`[pii-real-gliner] prepareLegalQuery « ${phrase} » → ${JSON.stringify(res)}`);
    if (res.ok) expect(res.query.toLowerCase()).not.toContain("lemarchand");
  }, 300_000);
});
