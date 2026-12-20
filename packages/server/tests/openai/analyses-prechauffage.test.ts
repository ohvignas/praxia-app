// Préchauffage du détecteur de noms : son chargement à froid (24 à 80 s mesurés) ne doit plus retarder la première
// génération d'une affaire française. Il se fait en tâche de fond à l'ouverture de l'affaire, sur un texte fixe, sans
// rien envoyer nulle part. Détecteur factice : aucun modèle chargé, aucun accès réseau.
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { GLINER_MANIFEST } from "@praxia/pii-detector";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handleChatCompletions } from "../../src/api/v1/openai/chat-completions.js";
import { handleGetCase } from "../../src/api/v1/praxia/cases/handlers.js";
import type { TokenSource } from "../../src/legal-remote/config.js";
import { createRemoteLegalSearchService, type RemoteLegalSearchService } from "../../src/legal-remote/remote-search.js";
import {
  GLINER_WARMUP_TEXT,
  registerBackendGlinerDetector,
  resetBackendGlinerForTests,
  warmBackendGlinerDetector,
} from "../../src/pii-bootstrap.js";
import { makePraxiaCtx, SAMPLE_CASE } from "../praxia/_fixtures.js";
import { makeCtx } from "./_fixtures.js";

let dir: string;
beforeEach(() => {
  resetBackendGlinerForTests();
  dir = mkdtempSync(join(tmpdir(), "praxia-gliner-warm-"));
});
afterEach(() => {
  resetBackendGlinerForTests();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

/** Fichiers creux aux bonnes tailles : le modèle « est installé » sans un octet réel. */
function installModel(): void {
  for (const f of GLINER_MANIFEST.files) {
    const p = join(dir, f.path);
    mkdirSync(join(p, ".."), { recursive: true });
    const fd = openSync(p, "w");
    ftruncateSync(fd, f.size);
    closeSync(fd);
  }
}

/** Détecteur dont le premier appel « charge le modèle » jusqu'à ce que le test le libère. */
function coldDetector() {
  let loaded = false;
  let release!: () => void;
  const loading = new Promise<void>((resolve) => {
    release = resolve;
  });
  const coldTexts: string[] = [];
  const texts: string[] = [];
  const detect = vi.fn(async (text: string) => {
    texts.push(text);
    if (!loaded) {
      coldTexts.push(text);
      await loading;
      loaded = true;
    }
    return [];
  });
  return { detector: { detect, isReady: () => loaded }, release, coldTexts, texts };
}

function legalServer() {
  const fetchImpl = vi.fn((_url: string | URL | Request, _init?: RequestInit) =>
    Promise.resolve(
      new Response(JSON.stringify({ baseVersion: "2026.11.20", semantic: "fts-only", hits: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
  const token: TokenSource & { get: ReturnType<typeof vi.fn> } = {
    get: vi.fn(() => Promise.resolve("jeton-de-test")),
    invalidate: () => undefined,
  };
  const service = createRemoteLegalSearchService(
    {},
    { config: { baseUrl: "https://legal-api.praxia.illith.com", host: "legal-api.praxia.illith.com", token }, fetchImpl },
  )!;
  return { service, fetchImpl, token };
}

const CASE_FR = { id: "dossier-a", jurisdiction_id: "FR", matter: "Bail d'habitation", client_name: "Karim Benali" };
const BODY = {
  model: "praxia-local",
  messages: [{ role: "user" as const, content: "Le client du cabinet est Karim Benali.\n\nAnalyse le dossier." }],
  praxia_case_id: "dossier-a",
  praxia_whole_case: true,
};

describe("préchauffage du détecteur de noms", () => {
  it("the first generation after warm-up does not wait for the model to load", async () => {
    installModel();
    const cold = coldDetector();
    registerBackendGlinerDetector({ modelDir: dir, download: false, detector: cold.detector });
    const { service, fetchImpl } = legalServer();

    const warm = warmBackendGlinerDetector();
    cold.release();
    expect(await warm).toBe(true);

    const ctx = makeCtx({
      cases: { get: () => Promise.resolve(CASE_FR) },
      loadWholeCaseSources: () => Promise.resolve([]),
      remoteLegalSearch: service,
    });
    await handleChatCompletions(BODY, "valid-token", ctx);

    // Le seul appel « à froid » est celui du préchauffage, sur son texte fixe ; la requête de l'affaire arrive à chaud.
    expect(cold.coldTexts).toEqual([GLINER_WARMUP_TEXT]);
    expect(cold.texts).toEqual([GLINER_WARMUP_TEXT, "bail d'habitation"]);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("a generation started while the detector is still loading waits for that same load, then sends", async () => {
    installModel();
    const cold = coldDetector();
    registerBackendGlinerDetector({ modelDir: dir, download: false, detector: cold.detector });
    const { service, fetchImpl } = legalServer();
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve(CASE_FR) },
      loadWholeCaseSources: () => Promise.resolve([]),
      remoteLegalSearch: service,
    });

    const warm = warmBackendGlinerDetector();
    const generation = handleChatCompletions(BODY, "valid-token", ctx);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchImpl).not.toHaveBeenCalled(); // rien ne part avant que la garde ait répondu
    cold.release();
    await Promise.all([warm, generation]);

    expect(fetchImpl).toHaveBeenCalledOnce();
    const sent = fetchImpl.mock.calls[0]![1]?.body;
    expect(typeof sent === "string" ? sent : "").toContain("bail d'habitation");
  });

  it("a failed load is not retried at every opening", async () => {
    installModel();
    const detect = vi.fn(() => Promise.reject(new Error("chargement impossible")));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    registerBackendGlinerDetector({ modelDir: dir, download: false, detector: { detect } });

    expect(await warmBackendGlinerDetector()).toBe(false);
    expect(await warmBackendGlinerDetector()).toBe(false);

    expect(detect).toHaveBeenCalledOnce();
  });

  it("warming up sends nothing: no request to the legal server, no token asked, no network call at all", async () => {
    installModel();
    const cold = coldDetector();
    registerBackendGlinerDetector({ modelDir: dir, download: false, detector: cold.detector });
    const { service, fetchImpl, token } = legalServer();
    const anyFetch = vi.fn(() => Promise.reject(new Error("réseau interdit pendant le préchauffage")));
    vi.stubGlobal("fetch", anyFetch);

    // Par le vrai chemin : ouverture d'une affaire française, service juridique réel branché sur un réseau espion.
    const praxia = makePraxiaCtx();
    praxia.remoteLegalSearch = service;
    praxia.warmLegalNameDetector = warmBackendGlinerDetector;
    praxia.cases.get.mockResolvedValueOnce({ ...SAMPLE_CASE, jurisdiction_id: "FR" });
    await handleGetCase(SAMPLE_CASE.id, "valid-token", praxia, { dataDir: "/tmp" });
    await vi.waitFor(() => expect(cold.detector.detect).toHaveBeenCalledOnce());
    cold.release();
    expect(await warmBackendGlinerDetector()).toBe(true);

    // Aucune requête : ni vers le serveur juridique, ni ailleurs. (Le jeton est lu localement pour savoir si la
    // recherche est proposée sur ce poste ; il n'est envoyé nulle part.)
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(anyFetch).not.toHaveBeenCalled();
    expect(token.get.mock.calls.length).toBeLessThanOrEqual(1);
    // Le détecteur n'a vu qu'un texte fixe, écrit dans le code : rien d'une affaire.
    expect(cold.texts).toEqual([GLINER_WARMUP_TEXT]);
    expect(GLINER_WARMUP_TEXT).toBe("licenciement pour faute grave");
  });

  it("is asked once: several openings share the same load", async () => {
    installModel();
    const cold = coldDetector();
    registerBackendGlinerDetector({ modelDir: dir, download: false, detector: cold.detector });

    const all = Promise.all([warmBackendGlinerDetector(), warmBackendGlinerDetector(), warmBackendGlinerDetector()]);
    cold.release();
    expect(await all).toEqual([true, true, true]);
    expect(await warmBackendGlinerDetector()).toBe(true);

    expect(cold.detector.detect).toHaveBeenCalledOnce();
  });

  it("model not on disk: nothing is loaded and no download is started by the warm-up", async () => {
    const cold = coldDetector();
    const download = vi.fn(() => Promise.resolve());
    registerBackendGlinerDetector({ modelDir: dir, download, detector: cold.detector });

    expect(await warmBackendGlinerDetector()).toBe(false);

    expect(cold.detector.detect).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });

  it("detector not ready when the generation starts: nothing is sent, and the text says why", async () => {
    // Modèle absent : la garde refuse (repli actuel), la génération se fait.
    const cold = coldDetector();
    registerBackendGlinerDetector({ modelDir: dir, download: false, detector: cold.detector });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { service, fetchImpl } = legalServer();
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve(CASE_FR) },
      loadWholeCaseSources: () => Promise.resolve([]),
      remoteLegalSearch: service,
    });

    const r = await handleChatCompletions(BODY, "valid-token", ctx);

    expect(fetchImpl).not.toHaveBeenCalled();
    const text = (r as { body: { choices: Array<{ message: { content: string } }> } }).body.choices[0]!.message.content;
    expect(text).toMatch(/rien n'a été envoyé à la bibliothèque juridique/);
    expect(text).not.toMatch(/quelques minutes/);
  });
});

/** Service de recherche en ligne réduit à ce que l'ouverture d'une affaire consulte : « proposée sur ce poste ? ». */
function online(available: boolean | Error): RemoteLegalSearchService {
  return {
    available: () => (available instanceof Error ? Promise.reject(available) : Promise.resolve(available)),
  } as unknown as RemoteLegalSearchService;
}

describe("ouverture d'une affaire", () => {
  it("a French case warms the detector in the background, without delaying the answer", async () => {
    const ctx = makePraxiaCtx();
    const warm = vi.fn(() => new Promise<boolean>(() => undefined)); // ne se termine jamais
    ctx.warmLegalNameDetector = warm;
    ctx.remoteLegalSearch = online(true);
    ctx.cases.get.mockResolvedValueOnce({ ...SAMPLE_CASE, jurisdiction_id: "FR" });

    const r = await handleGetCase(SAMPLE_CASE.id, "valid-token", ctx, { dataDir: "/tmp" });

    expect(r.ok).toBe(true);
    await vi.waitFor(() => expect(warm).toHaveBeenCalledOnce());
  });

  it.each([
    { name: "no licence on this machine", remote: () => online(false) },
    { name: "licence state cannot be read", remote: () => online(new Error("canal")) },
    { name: "online search switched off", remote: () => null },
  ])("$name: the 1.2 GB model is not loaded for nothing", async ({ remote }) => {
    const ctx = makePraxiaCtx();
    const warm = vi.fn(() => Promise.resolve(true));
    ctx.warmLegalNameDetector = warm;
    ctx.remoteLegalSearch = remote();
    ctx.cases.get.mockResolvedValueOnce({ ...SAMPLE_CASE, jurisdiction_id: "FR" });

    const r = await handleGetCase(SAMPLE_CASE.id, "valid-token", ctx, { dataDir: "/tmp" });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(r.ok).toBe(true);
    expect(warm).not.toHaveBeenCalled();
  });

  it("a failing warm-up never breaks the opening of the case", async () => {
    const ctx = makePraxiaCtx();
    ctx.warmLegalNameDetector = vi.fn(() => Promise.reject(new Error("boom")));
    ctx.remoteLegalSearch = online(true);
    ctx.cases.get.mockResolvedValueOnce({ ...SAMPLE_CASE, jurisdiction_id: "FR" });

    const r = await handleGetCase(SAMPLE_CASE.id, "valid-token", ctx, { dataDir: "/tmp" });

    expect(r.ok).toBe(true);
  });

  it.each([{ jurisdiction_id: "CA-QC" }, { jurisdiction_id: null }])("another law or none ($jurisdiction_id): no warm-up", async (law) => {
    const ctx = makePraxiaCtx();
    const warm = vi.fn(() => Promise.resolve(true));
    ctx.warmLegalNameDetector = warm;
    ctx.remoteLegalSearch = online(true);
    ctx.cases.get.mockResolvedValueOnce({ ...SAMPLE_CASE, ...law });

    await handleGetCase(SAMPLE_CASE.id, "valid-token", ctx, { dataDir: "/tmp" });

    expect(warm).not.toHaveBeenCalled();
  });
});
