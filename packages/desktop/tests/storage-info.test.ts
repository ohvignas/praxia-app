// Réglages › Stockage affichait « Xenova/all-MiniLM-L6-v2 ~0.1 Go » alors que le backend
// utilise bge-m3. La réponse de praxia:storage-info est construite par une fonction pure.
import { describe, expect, it } from "vitest";
import {
  buildStorageInfo,
  embedModelRequiredFreeBytes,
  PRAXIA_EMBED_MODEL,
  PRAXIA_EMBED_MODEL_BYTES,
} from "../electron/storage-info";

const GIB = 1024 ** 3;
const base = {
  dataRoot: "/Users/test/PraxiaData",
  totalMemBytes: 16 * GIB,
  chatModel: { id: "qwen3.5:4b", name: "Qwen 3.5 4B", sizeLabel: "3,4 Go" },
  contextLength: 16_384,
  requiredBytes: 10 * GIB,
  usage: null,
};

describe("buildStorageInfo (praxia:storage-info)", () => {
  it("modèle d'embeddings = bge-m3 réellement utilisé, taille issue de la constante unique", () => {
    const info = buildStorageInfo(base);
    expect(PRAXIA_EMBED_MODEL).toBe("bge-m3");
    expect(info.embeddingName).toBe("bge-m3");
    expect(info.embeddingSize).toBe("≈ 1,2\u00a0Go");
    expect(JSON.stringify(info)).not.toMatch(/MiniLM/);
  });

  it("champs du modèle de chat, RAM, contexte, espace requis", () => {
    const info = buildStorageInfo(base);
    expect(info).toMatchObject({
      configured: true,
      dataRoot: "/Users/test/PraxiaData",
      totalRamGb: 16,
      modelId: "qwen3.5:4b",
      modelName: "Qwen 3.5 4B",
      modelSize: "3,4 Go",
      contextLength: 16_384,
      requiredSpace: "10\u00a0Go",
      usage: null,
    });
  });

  it("stockage non configuré : configured false, dataRoot null, usage null (rien d'inventé)", () => {
    const info = buildStorageInfo({ ...base, dataRoot: null });
    expect(info.configured).toBe(false);
    expect(info.dataRoot).toBeNull();
    expect(info.usage).toBeNull();
  });

  it("usage réel formaté", () => {
    const info = buildStorageInfo({ ...base, usage: { totalBytes: 2 * GIB, modelsBytes: 1.5 * GIB, dataBytes: 0.5 * GIB } });
    expect(info.usage).toEqual({
      totalBytes: 2 * GIB,
      totalLabel: "2\u00a0Go",
      modelsBytes: 1.5 * GIB,
      modelsLabel: "1,5\u00a0Go",
      dataBytes: 0.5 * GIB,
      dataLabel: "512\u00a0Mo",
    });
  });

  it("espace libre exigé pour installer bge-m3 = taille + marge, dérivé de la même constante", () => {
    expect(PRAXIA_EMBED_MODEL_BYTES).toBeCloseTo(1.2 * GIB);
    expect(embedModelRequiredFreeBytes()).toBeGreaterThan(PRAXIA_EMBED_MODEL_BYTES);
    expect(embedModelRequiredFreeBytes()).toBeCloseTo(1.5 * GIB);
  });
});
