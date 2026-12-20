/**
 * Intégration RÉELLE (pas de mock du détecteur) : la requête cloud premium
 * construite par PortalProxyLlmClient → pseudonymizeMessages ne doit JAMAIS
 * contenir en clair un nom de personne que seul GLiNER peut détecter (aucune
 * regex ne capte un nom propre nu).
 *
 * Nécessite le vrai modèle GLiNER en local :
 *   PRAXIA_GLINER_MODEL_DIR=/chemin/vers/gliner_multi_pii-v1 pnpm test
 * Sans cette variable, le test est sauté (et le signale).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { GlinerDetectorImpl, setGlinerDetector } from "@praxia/pii-detector";

import { PortalProxyLlmClient } from "../electron/portal-llm-client";
import { PseudonymizationLeakError, pseudonymizeMessages } from "../electron/pseudonymizer";

const MODEL_DIR = process.env["PRAXIA_GLINER_MODEL_DIR"]?.trim() ?? "";
const SKIP_NOTICE =
  "[pseudonymizer-gliner.integration] SAUTÉ : PRAXIA_GLINER_MODEL_DIR non défini (modèle GLiNER absent).";

function sseOk(): Response {
  const bytes = new TextEncoder().encode(
    `data: ${JSON.stringify({ choices: [{ delta: { content: "ok" } }] })}\n\ndata: [DONE]\n\n`,
  );
  return new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes);
        c.close();
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

afterEach(() => setGlinerDetector(null));

// Rend le saut visible dans le rapport (un `describe.skipIf` seul est muet).
it.skipIf(MODEL_DIR !== "")("GLiNER réel SAUTÉ : PRAXIA_GLINER_MODEL_DIR non défini", () => {
  console.warn(SKIP_NOTICE);
});

describe.skipIf(!MODEL_DIR)("pseudonymizer + GLiNER réel — requête cloud premium", () => {
  it("un nom de personne fictif ne part pas en clair vers le portail", async () => {
    setGlinerDetector(new GlinerDetectorImpl({ modelDir: MODEL_DIR }));

    const bodies: string[] = [];
    const client = new PortalProxyLlmClient({
      portalUrl: "https://portal.example.com",
      licenseKey: "test-license",
      localEmbed: () => Promise.resolve({ embedding: [] }),
      fetchImpl: (_url, init) => {
        bodies.push(typeof init?.body === "string" ? init.body : "");
        return Promise.resolve(sseOk());
      },
    });

    await client.chat({
      model: "praxia-cloud",
      messages: [
        {
          role: "user",
          content:
            "Rédige une lettre pour Maître Hortense Vaillancourt-Bérard concernant le dossier de bail commercial.",
        },
      ],
    });

    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toContain("Hortense");
    expect(bodies[0]).not.toContain("Vaillancourt");
    expect(bodies[0]).not.toContain("Bérard");
  }, 180_000);

  it("I1 — mode strict : « Vaillancourt » seul, dans un autre message, ne part pas en clair", async () => {
    const original = process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];
    process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = "1";
    try {
      setGlinerDetector(new GlinerDetectorImpl({ modelDir: MODEL_DIR }));
      const bodies: string[] = [];
      const client = new PortalProxyLlmClient({
        portalUrl: "https://portal.example.com",
        licenseKey: "test-license",
        localEmbed: () => Promise.resolve({ embedding: [] }),
        fetchImpl: (_url, init) => {
          bodies.push(typeof init?.body === "string" ? init.body : "");
          return Promise.resolve(sseOk());
        },
      });
      await client.chat({
        model: "praxia-cloud",
        messages: [
          {
            role: "user",
            content:
              "Rédige une lettre pour Maître Hortense Vaillancourt-Bérard concernant le bail. Mme Vaillancourt a payé.",
          },
          { role: "assistant", content: "D'accord, je prépare la lettre." },
          { role: "user", content: "Et pour Vaillancourt, que conseilles-tu ?" },
        ],
      });
      expect(bodies).toHaveLength(1);
      for (const secret of ["Hortense", "Vaillancourt", "Bérard"]) {
        expect(bodies[0]).not.toContain(secret);
      }
    } finally {
      if (original === undefined) delete process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];
      else process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = original;
    }
  }, 180_000);
});

/**
 * Cas Unicode et multi-messages avec de VRAIES détections GLiNER, en mode
 * strict PAR DÉFAUT (flag absent). Un modèle chargé une fois pour le bloc.
 * Aucun texte n'est journalisé : seulement des nombres.
 */
describe.skipIf(!MODEL_DIR)("pseudonymizer strict par défaut + GLiNER réel — cas Unicode", () => {
  const original = process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];
  let det: GlinerDetectorImpl;

  beforeAll(async () => {
    delete process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];
    det = new GlinerDetectorImpl({ modelDir: MODEL_DIR });
    await det.initialize();
  }, 180_000);
  afterAll(() => {
    if (original === undefined) delete process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];
    else process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = original;
  });

  /** Forme comparable : sans `\p{Cf}`, NFC, minuscules. */
  const canon = (t: string): string => t.replace(/\p{Cf}/gu, "").normalize("NFC").toLowerCase();
  const leaked = (masked: readonly string[], secrets: readonly string[]): string[] =>
    secrets.filter((s) => masked.some((m) => canon(m).includes(canon(s))));

  async function run(texts: string[]): Promise<string[]> {
    setGlinerDetector(det);
    return (await pseudonymizeMessages(texts)).masked;
  }

  it("U+200B entre prénom et nom : le nom ne part pas, ni dans un autre message", async () => {
    const masked = await run(["Courrier de Maître Jean​Martinez reçu hier.", "Martinez a répondu ce matin."]);
    expect(leaked(masked, ["Martinez"])).toEqual([]);
  }, 180_000);

  it("U+00AD dans le prénom : le nom ne part pas", async () => {
    const masked = await run(["Lettre pour Maître Hor­tense Vaillancourt concernant le bail."]);
    expect(leaked(masked, ["Hortense", "Vaillancourt"])).toEqual([]);
  }, 180_000);

  it("NFD : « Bérard » décomposé ne part pas (NFC ou NFD)", async () => {
    const masked = await run([
      "Rédige une lettre pour Maître Hortense Bérard concernant le bail.".normalize("NFD"),
      "Mme Bérard a payé le loyer.",
    ]);
    expect(leaked(masked, ["Hortense", "Bérard"])).toEqual([]);
  }, 180_000);

  it("Nguyễn partiellement décomposé (ê + U+0303) : masqué, ou envoi refusé", async () => {
    const text = "Client : Nguyễn Văn An, associé de Kim Lê.";
    try {
      const masked = await run([text]);
      expect(leaked(masked, ["Nguyễn", "Kim Lê"])).toEqual([]);
      console.info("[gliner réel] Nguyễn : masqué");
    } catch (e) {
      expect(e).toBeInstanceOf(PseudonymizationLeakError);
      console.info("[gliner réel] Nguyễn : envoi refusé (PseudonymizationLeakError)");
    }
  }, 180_000);

  it("Vaillancourt sur plusieurs messages (MAJUSCULES, minuscules, NFD) ne part pas", async () => {
    const masked = await run([
      "Rédige une lettre pour Maître Hortense Vaillancourt-Bérard concernant le bail.",
      "D'accord, je prépare la lettre.",
      "Ajoute que VAILLANCOURT conteste le commandement.",
      "Et vaillancourt demande un délai.",
      "Mme Bérard signera.".normalize("NFD"),
    ]);
    expect(leaked(masked, ["Hortense", "Vaillancourt", "Bérard"])).toEqual([]);
  }, 180_000);

  it("débit et RSS sur un texte long (≥ 10 fenêtres)", async () => {
    const sentence = "Le contrat de bail commercial prévoit une clause résolutoire classique. ";
    const text = `${sentence.repeat(330)}Le bailleur, M. Gaspard Tremblay-Ouellet, a délivré un commandement. ${sentence.repeat(330)}`;
    global.gc?.();
    const rssBefore = process.memoryUsage().rss;
    const t0 = performance.now();
    const masked = await run([text]);
    const ms = performance.now() - t0;
    const rssAfter = process.memoryUsage().rss;
    const words = text.split(/\s+/).length;
    const windows = Math.ceil(words / 384);
    const mb = (n: number): number => Math.round(n / 1024 / 1024);
    console.info(
      `[gliner réel] ${text.length} car., ~${words} mots, ~${windows} fenêtres : ` +
        `${ms.toFixed(0)} ms (${(ms / windows).toFixed(0)} ms/fenêtre) ; ` +
        `RSS ${mb(rssBefore)} → ${mb(rssAfter)} Mo`,
    );
    expect(leaked(masked, ["Gaspard", "Tremblay", "Ouellet"])).toEqual([]);
  }, 300_000);
});
