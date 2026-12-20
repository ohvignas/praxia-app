import { createHash } from "node:crypto";
import type * as FsPromises from "node:fs/promises";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Compte les lectures disque : readFile (lecture complète) et handle.read (streaming).
// Crochets optionnels pour simuler un fichier modifié pendant le chargement.
const io = vi.hoisted(() => ({
  readFile: 0,
  reads: 0,
  afterStat: null as null | (() => void),
  afterRead: null as null | ((n: number) => void),
}));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  return {
    ...actual,
    readFile: (...args: Parameters<typeof actual.readFile>) => {
      io.readFile++;
      return actual.readFile(...args);
    },
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args);
      const read = handle.read.bind(handle) as (...r: unknown[]) => Promise<unknown>;
      const stat = handle.stat.bind(handle) as () => Promise<unknown>;
      Object.defineProperty(handle, "read", {
        value: async (...r: unknown[]) => {
          const n = ++io.reads;
          const res = await read(...r);
          io.afterRead?.(n);
          return res;
        },
      });
      Object.defineProperty(handle, "stat", {
        value: async () => {
          const st = await stat();
          io.afterStat?.();
          return st;
        },
      });
      return handle;
    },
  };
});

import {
  GLINER_MANIFEST,
  GlinerModelIntegrityError,
  getCacheDir,
  loadVerifiedGlinerModel,
  type GlinerManifest,
} from "../src/model-loader.js";

let tmpRoot: string;

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");

/** Manifeste de test : 2 petits fichiers écrits dans tmpRoot. */
function fixtureManifest(): GlinerManifest {
  const files = { "config.json": '{"model_type":"gliner"}', "onnx/model.onnx": "fake-onnx-bytes" };
  mkdirSync(join(tmpRoot, "onnx"), { recursive: true });
  for (const [p, c] of Object.entries(files)) writeFileSync(join(tmpRoot, p), c);
  return {
    repo: "test/repo",
    revision: "0".repeat(40),
    modelFile: "onnx/model.onnx",
    files: Object.entries(files).map(([path, c]) => ({
      path,
      sha256: sha(c),
      size: Buffer.byteLength(c),
    })),
  };
}

beforeEach(() => {
  io.readFile = 0;
  io.reads = 0;
  io.afterStat = null;
  io.afterRead = null;
  tmpRoot = mkdtempSync(join(tmpdir(), "praxia-pii-test-"));
});

afterEach(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("getCacheDir", () => {
  it("respects PRAXIA_MODELS_DIR env var", () => {
    const original = process.env["PRAXIA_MODELS_DIR"];
    process.env["PRAXIA_MODELS_DIR"] = tmpRoot;
    try {
      expect(getCacheDir()).toBe(join(tmpRoot, "gliner_multi_pii-v1"));
    } finally {
      if (original === undefined) delete process.env["PRAXIA_MODELS_DIR"];
      else process.env["PRAXIA_MODELS_DIR"] = original;
    }
  });
});

describe("GLINER_MANIFEST", () => {
  it("épingle le dépôt HF à une révision exacte (commit 40 hex)", () => {
    expect(GLINER_MANIFEST.repo).toBe("onnx-community/gliner_multi_pii-v1");
    expect(GLINER_MANIFEST.revision).toMatch(/^[a-f0-9]{40}$/);
  });

  it("épingle sha256 + taille de CHAQUE fichier, y compris les 5 configs JSON", () => {
    const paths = GLINER_MANIFEST.files.map((f) => f.path);
    for (const cfg of [
      "config.json",
      "gliner_config.json",
      "tokenizer_config.json",
      "special_tokens_map.json",
      "added_tokens.json",
    ]) {
      expect(paths).toContain(cfg);
    }
    expect(paths).toContain(GLINER_MANIFEST.modelFile);
    expect(paths).toContain("tokenizer.json");
    for (const f of GLINER_MANIFEST.files) {
      expect(f.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(f.size).toBeGreaterThan(0);
    }
  });

  it("charge le modèle fp32 (les variantes quantisées ont un rappel nul) au sha256 publié par HF", () => {
    expect(GLINER_MANIFEST.modelFile).toBe("onnx/model.onnx");
    const model = GLINER_MANIFEST.files.find((f) => f.path === GLINER_MANIFEST.modelFile);
    expect(model?.sha256).toBe("7704865e414f24591da6aee08716a25677855bc8a84af81396d90e40df1e68d2");
  });
});

describe("GLINER_MANIFEST figé (revue r1)", () => {
  it("est gelé en profondeur : ni le manifeste, ni la liste, ni un fichier ne sont modifiables", () => {
    expect(Object.isFrozen(GLINER_MANIFEST)).toBe(true);
    expect(Object.isFrozen(GLINER_MANIFEST.files)).toBe(true);
    for (const f of GLINER_MANIFEST.files) expect(Object.isFrozen(f)).toBe(true);
    const first = GLINER_MANIFEST.files[0] as { sha256: string };
    expect(() => {
      first.sha256 = "0".repeat(64);
    }).toThrow(TypeError);
  });
});

describe("loadVerifiedGlinerModel — I2 (stat avant lecture, hash en streaming)", () => {
  it("taille fausse ⇒ refus SANS lire le contenu du fichier", async () => {
    const manifest = fixtureManifest();
    writeFileSync(join(tmpRoot, "config.json"), "x".repeat(4096));
    await expect(loadVerifiedGlinerModel(tmpRoot, manifest)).rejects.toMatchObject({
      reason: "size_mismatch",
      file: "config.json",
    });
    expect(io.readFile).toBe(0);
    expect(io.reads).toBe(0);
  });

  it("hash calculé par blocs (streaming), contenu identique au fichier", async () => {
    const big = "abcdefghij".repeat(1000); // 10 000 o
    writeFileSync(join(tmpRoot, "big.bin"), big);
    const manifest: GlinerManifest = {
      repo: "t/r",
      revision: "0".repeat(40),
      modelFile: "big.bin",
      files: [{ path: "big.bin", sha256: sha(big), size: big.length }],
    };
    const files = await loadVerifiedGlinerModel(tmpRoot, manifest, { chunkBytes: 1024 });
    expect(files.get("big.bin")?.toString("utf8")).toBe(big);
    expect(io.readFile).toBe(0);
    expect(io.reads).toBeGreaterThanOrEqual(10);
  });

  it("le hash en streaming détecte toujours une corruption", async () => {
    const big = "abcdefghij".repeat(1000);
    writeFileSync(join(tmpRoot, "big.bin"), big.replace(/j$/, "J"));
    const manifest: GlinerManifest = {
      repo: "t/r",
      revision: "0".repeat(40),
      modelFile: "big.bin",
      files: [{ path: "big.bin", sha256: sha(big), size: big.length }],
    };
    await expect(
      loadVerifiedGlinerModel(tmpRoot, manifest, { chunkBytes: 1024 }),
    ).rejects.toMatchObject({ reason: "sha256_mismatch", file: "big.bin" });
  });

  function bigManifest(content: string): GlinerManifest {
    writeFileSync(join(tmpRoot, "big.bin"), content);
    return {
      repo: "t/r",
      revision: "0".repeat(40),
      modelFile: "big.bin",
      files: [{ path: "big.bin", sha256: sha(content), size: content.length }],
    };
  }

  it("R7 — fichier tronqué PENDANT la lecture ⇒ size_mismatch", async () => {
    const manifest = bigManifest("abcdefghij".repeat(1000));
    io.afterRead = (n) => {
      if (n === 1) truncateSync(join(tmpRoot, "big.bin"), 3000);
    };
    await expect(
      loadVerifiedGlinerModel(tmpRoot, manifest, { chunkBytes: 1024 }),
    ).rejects.toMatchObject({ reason: "size_mismatch", file: "big.bin" });
  });

  it("R7 — fichier qui GROSSIT après le stat ⇒ size_mismatch (même si le début est intact)", async () => {
    const manifest = bigManifest("abcdefghij".repeat(1000));
    io.afterStat = () => appendFileSync(join(tmpRoot, "big.bin"), "EXTRA");
    await expect(
      loadVerifiedGlinerModel(tmpRoot, manifest, { chunkBytes: 1024 }),
    ).rejects.toMatchObject({ reason: "size_mismatch", file: "big.bin" });
  });
});

describe("loadVerifiedGlinerModel", () => {
  it("retourne le contenu des fichiers quand tout correspond au manifeste", async () => {
    const manifest = fixtureManifest();
    const files = await loadVerifiedGlinerModel(tmpRoot, manifest);
    expect(files.get("config.json")?.toString("utf8")).toBe('{"model_type":"gliner"}');
    expect(files.get("onnx/model.onnx")?.toString("utf8")).toBe("fake-onnx-bytes");
  });

  it("refuse explicitement un fichier dont le sha256 ne correspond pas", async () => {
    const manifest = fixtureManifest();
    writeFileSync(join(tmpRoot, "config.json"), '{"model_type":"evil!!"}'); // même taille
    const err = await loadVerifiedGlinerModel(tmpRoot, manifest).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GlinerModelIntegrityError);
    expect((err as GlinerModelIntegrityError).reason).toBe("sha256_mismatch");
    expect((err as GlinerModelIntegrityError).file).toBe("config.json");
  });

  it("refuse un fichier de taille inattendue", async () => {
    const manifest = fixtureManifest();
    writeFileSync(join(tmpRoot, "onnx/model.onnx"), "x");
    await expect(loadVerifiedGlinerModel(tmpRoot, manifest)).rejects.toMatchObject({
      reason: "size_mismatch",
      file: "onnx/model.onnx",
    });
  });

  it("refuse un fichier manquant", async () => {
    const manifest = fixtureManifest();
    rmSync(join(tmpRoot, "config.json"));
    await expect(loadVerifiedGlinerModel(tmpRoot, manifest)).rejects.toMatchObject({
      reason: "missing",
      file: "config.json",
    });
  });

  it("n'effectue AUCUN accès réseau (pas de téléchargement HF)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(loadVerifiedGlinerModel(join(tmpRoot, "absent"))).rejects.toBeInstanceOf(
      GlinerModelIntegrityError,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
