// Téléchargement du modèle GLiNER : faux serveur (aucun accès réseau), petits fichiers fictifs.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ensureGlinerModel,
  glinerFileUrl,
  glinerModelInstalled,
  GlinerDownloadError,
  GlinerModelIntegrityError,
  GLINER_MANIFEST,
  type GlinerManifest,
} from "../src/index.js";

const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
const ONNX = Buffer.from("faux-modele-onnx-0123456789");
const TOK = Buffer.from('{"tok":1}');

const manifest: GlinerManifest = {
  repo: "test/fake",
  revision: "a".repeat(40),
  modelFile: "onnx/model.onnx",
  files: [
    { path: "onnx/model.onnx", sha256: sha(ONNX), size: ONNX.length },
    { path: "tokenizer.json", sha256: sha(TOK), size: TOK.length },
  ],
};
const CONTENT: Record<string, Buffer> = { "onnx/model.onnx": ONNX, "tokenizer.json": TOK };

interface Call {
  url: string;
  range: string | undefined;
}

/** Faux Hugging Face : redirige vers un CDN hf.co, honore (ou non) l'en-tête Range. */
function fakeHub(opts: { honorRange?: boolean; corrupt?: string; redirectTo?: string; failAfter?: number } = {}) {
  const calls: Call[] = [];
  const doFetch = (url: string, init: RequestInit): Promise<Response> => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({ url, range: headers["Range"] });
    const u = new URL(url);
    if (u.hostname === "huggingface.co") {
      return Promise.resolve(
        new Response(null, { status: 302, headers: { location: opts.redirectTo ?? `https://cdn-lfs.hf.co${u.pathname}` } }),
      );
    }
    const path = u.pathname.split("/resolve/")[1]!.split("/").slice(1).join("/");
    let body = Buffer.from(CONTENT[path]!);
    if (opts.corrupt === path) body = Buffer.from(body.map((c) => c ^ 1));
    const m = /^bytes=(\d+)-$/u.exec(headers["Range"] ?? "");
    if (m && opts.honorRange !== false) {
      const from = Number(m[1]);
      if (from >= body.length) return Promise.resolve(new Response(null, { status: 416 }));
      return Promise.resolve(new Response(body.subarray(from), { status: 206 }));
    }
    if (opts.failAfter !== undefined && path === "onnx/model.onnx") {
      const head = body.subarray(0, opts.failAfter);
      let sent = false;
      const stream = new ReadableStream<Uint8Array>({
        pull(c) {
          if (!sent) {
            sent = true;
            c.enqueue(new Uint8Array(head));
          } else c.error(new Error("coupure réseau"));
        },
      });
      return Promise.resolve(new Response(stream, { status: 200 }));
    }
    return Promise.resolve(new Response(body, { status: 200 }));
  };
  return { calls, doFetch };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "gliner-dl-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("ensureGlinerModel", () => {
  it("URL officielle : dépôt et révision épinglés (jamais « main »)", () => {
    expect(glinerFileUrl(GLINER_MANIFEST, GLINER_MANIFEST.files[0]!)).toBe(
      "https://huggingface.co/onnx-community/gliner_multi_pii-v1/resolve/2e0397a7e8a250d76c37122232b3cbde42c8d629/onnx/model.onnx",
    );
  });

  it("télécharge, vérifie, rend le modèle installé et publie la progression", async () => {
    const hub = fakeHub();
    const seen: number[] = [];
    await ensureGlinerModel({ modelDir: dir, manifest, fetch: hub.doFetch, onProgress: (p) => seen.push(p.receivedBytes) });
    expect(readFileSync(join(dir, "onnx/model.onnx"))).toEqual(ONNX);
    expect(glinerModelInstalled(dir, manifest)).toBe(true);
    expect(seen.at(-1)).toBe(ONNX.length + TOK.length);
    expect(existsSync(join(dir, "onnx/model.onnx.part"))).toBe(false);
  });

  it("ne retélécharge pas un modèle déjà conforme", async () => {
    await ensureGlinerModel({ modelDir: dir, manifest, fetch: fakeHub().doFetch });
    const hub = fakeHub();
    await ensureGlinerModel({ modelDir: dir, manifest, fetch: hub.doFetch });
    expect(hub.calls).toHaveLength(0);
  });

  it("reprend un téléchargement interrompu (Range) sans repartir de zéro", async () => {
    const cut = fakeHub({ failAfter: 10 });
    await expect(ensureGlinerModel({ modelDir: dir, manifest, fetch: cut.doFetch })).rejects.toThrow();
    expect(readFileSync(join(dir, "onnx/model.onnx.part"))).toEqual(ONNX.subarray(0, 10));
    expect(existsSync(join(dir, "onnx/model.onnx"))).toBe(false);
    const hub = fakeHub();
    await ensureGlinerModel({ modelDir: dir, manifest, fetch: hub.doFetch });
    expect(hub.calls.find((c) => c.url.includes("cdn-lfs") && c.url.endsWith("model.onnx"))?.range).toBe("bytes=10-");
    expect(readFileSync(join(dir, "onnx/model.onnx"))).toEqual(ONNX);
  });

  it("serveur qui ignore Range : repart de zéro, fichier final conforme", async () => {
    mkdirSync(join(dir, "onnx"), { recursive: true });
    writeFileSync(join(dir, "onnx/model.onnx.part"), ONNX.subarray(0, 5));
    await ensureGlinerModel({ modelDir: dir, manifest, fetch: fakeHub({ honorRange: false }).doFetch });
    expect(readFileSync(join(dir, "onnx/model.onnx"))).toEqual(ONNX);
  });

  it("SHA-256 différent : refus, aucun fichier sous son vrai nom, .part supprimé", async () => {
    const err = await ensureGlinerModel({ modelDir: dir, manifest, fetch: fakeHub({ corrupt: "onnx/model.onnx" }).doFetch }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(GlinerModelIntegrityError);
    expect((err as GlinerModelIntegrityError).reason).toBe("sha256_mismatch");
    expect(existsSync(join(dir, "onnx/model.onnx"))).toBe(false);
    expect(existsSync(join(dir, "onnx/model.onnx.part"))).toBe(false);
    expect(glinerModelInstalled(dir, manifest)).toBe(false);
  });

  it("fichier final altéré sur disque : retiré puis retéléchargé", async () => {
    await ensureGlinerModel({ modelDir: dir, manifest, fetch: fakeHub().doFetch });
    writeFileSync(join(dir, "tokenizer.json"), Buffer.from('{"tok":2}'));
    await ensureGlinerModel({ modelDir: dir, manifest, fetch: fakeHub().doFetch });
    expect(readFileSync(join(dir, "tokenizer.json"))).toEqual(TOK);
  });

  it("redirection vers un hôte hors Hugging Face : refusée", async () => {
    const err = await ensureGlinerModel({
      modelDir: dir,
      manifest,
      fetch: fakeHub({ redirectTo: "https://evil.example/x" }).doFetch,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GlinerDownloadError);
    expect(existsSync(join(dir, "onnx/model.onnx"))).toBe(false);
  });

  it("délai sans octet reçu : coupure, GlinerDownloadError, .part gardé pour la reprise", async () => {
    let calls = 0;
    const stalled = (url: string): Promise<Response> => {
      calls += 1;
      if (new URL(url).hostname === "huggingface.co") {
        return Promise.resolve(new Response(null, { status: 302, headers: { location: url.replace("huggingface.co", "cdn-lfs.hf.co") } }));
      }
      let sent = false;
      // Envoie 4 octets puis se tait (jamais de fin).
      const stream = new ReadableStream<Uint8Array>({
        pull(c) {
          if (!sent) {
            sent = true;
            c.enqueue(new Uint8Array(ONNX.subarray(0, 4)));
          }
          return new Promise(() => undefined);
        },
      });
      return Promise.resolve(new Response(stream, { status: 200 }));
    };
    const err = await ensureGlinerModel({ modelDir: dir, manifest, fetch: stalled, idleTimeoutMs: 50 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GlinerDownloadError);
    expect((err as Error).message).toContain("aucun octet");
    expect(calls).toBeGreaterThan(0);
    expect(readFileSync(join(dir, "onnx/model.onnx.part"))).toEqual(ONNX.subarray(0, 4));
  });

  it("serveur qui ne répond jamais : coupure par la durée totale", async () => {
    const err = await ensureGlinerModel({
      modelDir: dir,
      manifest,
      fetch: () => new Promise<Response>(() => undefined),
      idleTimeoutMs: 10_000,
      totalTimeoutMs: 50,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GlinerDownloadError);
    expect((err as Error).message).toContain("durée maximale");
  });

  it("le délai d'inactivité est suspendu pendant la vérification SHA-256 locale", async () => {
    // A à télécharger, B (8 Mo, lu par blocs de 64 Ko : des dizaines de tours de boucle) déjà présent et
    // conforme : son hachage dure, en temps simulé, bien plus que le délai d'inactivité ; C à télécharger
    // ensuite. Rien ne doit être abandonné.
    const big = Buffer.alloc(8 * 1024 * 1024);
    const m: GlinerManifest = {
      ...manifest,
      files: [
        { path: "a.json", sha256: sha(TOK), size: TOK.length },
        { path: "b.bin", sha256: sha(big), size: big.length },
        { path: "c.json", sha256: sha(TOK), size: TOK.length },
      ],
    };
    writeFileSync(join(dir, "b.bin"), big);
    const direct = (): Promise<Response> => Promise.resolve(new Response(Buffer.from(TOK), { status: 200 }));
    // Minuterie contrôlée : seuls setTimeout/clearTimeout sont simulés, le temps n'avance que quand le test le
    // décide (donc rien ne dépend de la vitesse ou de la charge de la machine ; les E/S réelles restent réelles).
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let advances = 0;
    let stop = false;
    // Fenêtre = de la fin de A (3e événement de progression : départ, octets reçus, fin ; la boucle enchaîne
    // ensuite, sans attente, sur le hachage de B) jusqu'au 1er événement de C.
    let aEvents = 0;
    let aDone = false;
    const onProgress = (p: { file: string }): void => {
      if (p.file === "a.json" && ++aEvents === 3) aDone = true;
      if (p.file === "c.json") aDone = false; // C commence (sa minuterie est armée juste après) : fenêtre close
    };
    // Pilote : tant que B est haché (A est rangé, C n'a pas commencé), chaque tour de boucle
    // d'événements fait avancer l'horloge simulée de 10 s, soit 10× le délai d'inactivité (1 s). Si le délai
    // n'était pas suspendu pendant ce hachage, il se déclencherait et le téléchargement serait abandonné.
    // Hors de cette fenêtre l'horloge est figée : les phases réseau (A, C) ne peuvent pas expirer à tort.
    const driver = (async () => {
      while (!stop) {
        if (aDone) {
          vi.advanceTimersByTime(10_000);
          advances += 1;
        }
        await new Promise<void>((r) => setImmediate(r));
      }
    })();
    try {
      await ensureGlinerModel({ modelDir: dir, manifest: m, fetch: direct, onProgress, idleTimeoutMs: 1_000, totalTimeoutMs: 1e9 });
    } finally {
      stop = true;
      await driver;
      vi.useRealTimers();
    }
    expect(advances).toBeGreaterThan(0); // l'horloge a bien couru pendant le hachage de B
    expect(readFileSync(join(dir, "c.json"))).toEqual(TOK);
  }, 30_000);
});
