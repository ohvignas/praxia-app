// T12 — approvisionnement du modèle GLiNER dans le processus backend : tant que le modèle
// n'est pas sur le disque, téléchargement lancé une fois en arrière-plan et AUCUN envoi.
// Téléchargeur factice : aucun accès réseau, données fictives.
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, ftruncateSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GLINER_MANIFEST, GlinerModelIntegrityError, type EnsureGlinerModelOptions, type GlinerDetectOptions } from "@praxia/pii-detector";
import {
  backendGlinerStatus,
  registerBackendGlinerDetector,
  resetBackendGlinerForTests,
} from "../src/pii-bootstrap.js";
import { OnlinePseudonymizationError, withPseudonymizedFetch } from "../src/llm/online-pseudonymizer.js";
import { OPENROUTER_BASE_URL } from "../src/llm/openrouter.js";
import { agentErrorText, classifyAgentError } from "../src/api/v1/praxia/agent/agent-error.js";
import { prepareLegalQuery } from "../src/legal-remote/prepare-query.js";

const URL_CHAT = `${OPENROUTER_BASE_URL}/chat/completions`;
const body = (content: string): RequestInit => ({
  method: "POST",
  body: JSON.stringify({ model: "m", messages: [{ role: "user", content }] }),
});

let dir: string;
beforeEach(() => {
  resetBackendGlinerForTests();
  dir = mkdtempSync(join(tmpdir(), "praxia-gliner-dl-"));
});
afterEach(() => {
  resetBackendGlinerForTests();
  rmSync(dir, { recursive: true, force: true });
});

/** Téléchargeur contrôlé par le test : publie 42 %, puis attend `finish`. */
function controlledDownload() {
  let finish!: (err?: Error) => void;
  const fn = vi.fn((opts: EnsureGlinerModelOptions) => {
    opts.onProgress?.({ receivedBytes: 42, totalBytes: 100, file: "onnx/model.onnx" });
    return new Promise<void>((resolve, reject) => {
      finish = (err) => (err ? reject(err) : resolve());
    });
  });
  return { fn, finish: (err?: Error) => finish(err) };
}

/** Modèle « installé » : fichiers creux aux bonnes tailles (aucun octet réel sur le disque). */
function installHollowModel(): void {
  for (const f of GLINER_MANIFEST.files) {
    const p = join(dir, f.path);
    mkdirSync(join(p, ".."), { recursive: true });
    const fd = openSync(p, "w");
    ftruncateSync(fd, f.size);
    closeSync(fd);
  }
}

describe("approvisionnement GLiNER du backend", () => {
  it("premier envoi en ligne sans modèle : téléchargement lancé une fois, envoi refusé avec l'avancement", async () => {
    const dl = controlledDownload();
    registerBackendGlinerDetector({ modelDir: dir, download: dl.fn });
    const inner = vi.fn(() => Promise.resolve(new Response("{}")));
    const f = withPseudonymizedFetch("openrouter", inner);
    const err1 = await f(URL_CHAT, body("paul lemarchand")).catch((e: unknown) => e);
    const err2 = await f(URL_CHAT, body("paul lemarchand")).catch((e: unknown) => e);
    expect(dl.fn).toHaveBeenCalledTimes(1);
    expect(dl.fn.mock.calls[0]![0].modelDir).toBe(dir);
    expect(err1).toBeInstanceOf(OnlinePseudonymizationError);
    expect((err2 as OnlinePseudonymizationError).reason).toBe("detector_downloading");
    expect((err2 as OnlinePseudonymizationError).percent).toBe(42);
    expect(classifyAgentError(err2, { online: true })).toBe("online_pii_detector_downloading");
    expect((JSON.parse(agentErrorText(err2, { online: true })) as { message: string }).message).toContain("42 % reçus");
    expect(inner).not.toHaveBeenCalled();
    expect(backendGlinerStatus()).toEqual({ state: "downloading", percent: 42 });
    dl.finish();
  });

  it("recherche juridique pendant le téléchargement : refus detector_downloading", async () => {
    const dl = controlledDownload();
    registerBackendGlinerDetector({ modelDir: dir, download: dl.fn });
    expect(await prepareLegalQuery("Lemarchand a signé une rupture conventionnelle")).toMatchObject({
      ok: false,
      reason: "detector_downloading",
    });
    dl.finish();
  });

  it("téléchargement échoué : état failed, refus detector_missing, relancé au prochain envoi", async () => {
    const dl = controlledDownload();
    registerBackendGlinerDetector({ modelDir: dir, download: dl.fn });
    const f = withPseudonymizedFetch("openrouter", vi.fn(() => Promise.resolve(new Response("{}"))));
    await f(URL_CHAT, body("paul lemarchand")).catch(() => undefined);
    dl.finish(new Error("réseau"));
    await vi.waitFor(() => expect(backendGlinerStatus().state).toBe("failed"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const err = await f(URL_CHAT, body("paul lemarchand")).catch((e: unknown) => e);
    // Le second envoi relance le téléchargement (reprise) : refus pendant ce temps.
    expect(dl.fn).toHaveBeenCalledTimes(2);
    expect((err as OnlinePseudonymizationError).reason).toBe("detector_downloading");
  });

  it("téléchargement désactivé : jamais lancé, refus detector_missing", async () => {
    registerBackendGlinerDetector({ modelDir: dir, download: false });
    const err = await withPseudonymizedFetch("openrouter", vi.fn(() => Promise.resolve(new Response("{}"))))(
      URL_CHAT,
      body("paul lemarchand"),
    ).catch((e: unknown) => e);
    expect((err as OnlinePseudonymizationError).reason).toBe("detector_missing");
    expect(backendGlinerStatus().state).toBe("missing");
  });

  it("envoi en ligne : le détecteur réel reçoit la consigne « la société n'écarte pas la personne »", async () => {
    installHollowModel();
    const inner = { detect: vi.fn((_t: string, _s: number, _o?: GlinerDetectOptions) => Promise.resolve([])) };
    registerBackendGlinerDetector({ modelDir: dir, download: false, detector: inner });
    await withPseudonymizedFetch("openrouter", vi.fn(() => Promise.resolve(new Response("{}"))))(URL_CHAT, body("paul lemarchand"));
    expect(inner.detect.mock.calls.map((c) => c[2])).toEqual([{ organizationsYield: true }]);
  });

  it("fichier du modèle corrompu (GlinerModelIntegrityError) : supprimé, état failed, pas de rehachage au prochain envoi", async () => {
    installHollowModel();
    const inner = { detect: vi.fn(() => Promise.reject(new GlinerModelIntegrityError("sha256_mismatch", "tokenizer.json"))) };
    const dl = controlledDownload();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    registerBackendGlinerDetector({ modelDir: dir, download: dl.fn, detector: inner });
    const f = withPseudonymizedFetch("openrouter", vi.fn(() => Promise.resolve(new Response("{}"))));
    await f(URL_CHAT, body("paul lemarchand")).catch(() => undefined);
    expect(inner.detect).toHaveBeenCalledTimes(1);
    expect(existsSync(join(dir, "tokenizer.json"))).toBe(false);
    expect(existsSync(join(dir, "onnx/model.onnx"))).toBe(true);
    expect(backendGlinerStatus().state).toBe("failed");
    // Envoi suivant : contrôle rapide (tailles) en échec ⇒ téléchargement relancé, pas de rechargement.
    const err = await f(URL_CHAT, body("paul lemarchand")).catch((e: unknown) => e);
    expect(inner.detect).toHaveBeenCalledTimes(1);
    expect(dl.fn).toHaveBeenCalledTimes(1);
    expect((err as OnlinePseudonymizationError).reason).toBe("detector_downloading");
    dl.finish();
  });
});
