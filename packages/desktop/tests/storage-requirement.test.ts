// Espace demandé à l'accueil : UNE fonction de calcul, partagée par l'affichage, le bouton et la validation du main.
import { describe, expect, it } from "vitest";
import { GLINER_MANIFEST } from "@praxia/pii-detector";
import {
  ANONYMIZER_MODEL_BYTES,
  PRAXIA_BASE_STORAGE_BYTES,
  checkStorageSpace,
  computeStorageRequirement,
  requiredBytesOnDataVolume,
} from "../electron/storage-requirement";
import { PRAXIA_EMBED_MODEL_BYTES } from "../electron/storage-info";

const GIB = 1024 ** 3;
const LOCAL_8 = { kind: "local", sizeBytes: 8 * GIB } as const;
const ONLINE = { kind: "online" } as const;
const ALWAYS = PRAXIA_BASE_STORAGE_BYTES + PRAXIA_EMBED_MODEL_BYTES;

describe("computeStorageRequirement", () => {
  it("taille du modèle d'anonymisation = somme des fichiers épinglés du manifeste GLiNER", () => {
    expect(ANONYMIZER_MODEL_BYTES).toBe(GLINER_MANIFEST.files.reduce((sum, f) => sum + f.size, 0));
  });

  it.each([
    ["en ligne", "en ligne", ONLINE, "online", ALWAYS + ANONYMIZER_MODEL_BYTES],
    ["en ligne", "locale", ONLINE, "local", ALWAYS + ANONYMIZER_MODEL_BYTES],
    ["local 8 Go", "en ligne", LOCAL_8, "online", ALWAYS + 8 * GIB],
    ["local 8 Go", "locale", LOCAL_8, "local", ALWAYS + 8 * GIB],
  ] as const)("modèle %s, bibliothèque %s", (_m, _l, chatModel, library, total) => {
    const req = computeStorageRequirement({ chatModel, library });
    expect(req.totalBytes).toBe(total);
    expect(req.items.find((i) => i.key === "chat-model")?.bytes).toBe(chatModel.kind === "online" ? 0 : 8 * GIB);
    // Manifeste du pack inconnu : la bibliothèque compte 0.
    expect(req.items.find((i) => i.key === "library")?.bytes).toBe(0);
  });

  it("GLiNER n'est compté que pour l'IA en ligne", () => {
    expect(computeStorageRequirement({ chatModel: ONLINE, library: "online" }).items.some((i) => i.key === "anonymizer")).toBe(true);
    expect(computeStorageRequirement({ chatModel: LOCAL_8, library: "online" }).items.some((i) => i.key === "anonymizer")).toBe(false);
    expect(
      computeStorageRequirement({ chatModel: { kind: "skipped" }, library: "online" }).items.some((i) => i.key === "anonymizer"),
    ).toBe(false);
  });

  it("seuls la base, le modèle et la bibliothèque bloquent ; bge-m3 et GLiNER non (spec §3.2)", () => {
    const req = computeStorageRequirement({ chatModel: ONLINE, library: "local", localLibraryBytes: 5 * GIB });
    const blocking = Object.fromEntries(req.items.map((i) => [i.key, i.blocking]));
    expect(blocking).toEqual({ base: true, embedding: false, anonymizer: false, "chat-model": true, library: true });
    expect(req.blockingByVolume).toEqual({ data: PRAXIA_BASE_STORAGE_BYTES + 5 * GIB, home: 0 });
  });

  it("bibliothèque locale : taille du manifeste du pack quand elle est connue, sinon 0 ; en ligne toujours 0", () => {
    const lib = (library: "online" | "local", localLibraryBytes?: number | null) =>
      computeStorageRequirement({ chatModel: ONLINE, library, localLibraryBytes }).items.find((i) => i.key === "library")?.bytes;
    expect(lib("local", 27 * GIB)).toBe(27 * GIB);
    expect(lib("local", null)).toBe(0);
    expect(lib("local")).toBe(0);
    expect(lib("online", 27 * GIB)).toBe(0);
  });

  it("tout en ligne, 2 Go libres : pas de blocage (spec §3.2, point P2)", () => {
    const req = computeStorageRequirement({ chatModel: ONLINE, library: "online" });
    expect(checkStorageSpace(req, { dataFreeBytes: 2 * 1000 ** 3, homeFreeBytes: null, sameVolume: true })).toEqual({ ok: true });
  });

  it("modèle passé à l'étape Modèle : il n'est pas compté", () => {
    const req = computeStorageRequirement({ chatModel: { kind: "skipped" }, library: "online" });
    expect(req.items.find((i) => i.key === "chat-model")?.bytes).toBe(0);
    expect(req.totalBytes).toBe(ALWAYS);
  });

  it("répartit par disque : anonymisation dans le dossier personnel, le reste dans le dossier de données", () => {
    const req = computeStorageRequirement({ chatModel: ONLINE, library: "online" });
    expect(req.items.find((i) => i.key === "anonymizer")?.volume).toBe("home");
    for (const key of ["base", "embedding", "chat-model", "library"] as const) {
      expect(req.items.find((i) => i.key === key)?.volume).toBe("data");
    }
    expect(req.byVolume.home).toBe(ANONYMIZER_MODEL_BYTES);
    expect(req.byVolume.data).toBe(PRAXIA_BASE_STORAGE_BYTES + PRAXIA_EMBED_MODEL_BYTES);
  });
});

describe("checkStorageSpace", () => {
  const req = computeStorageRequirement({ chatModel: LOCAL_8, library: "online" });
  const BLOCKING = PRAXIA_BASE_STORAGE_BYTES + 8 * GIB;

  it("même disque : seules les lignes bloquantes comptent", () => {
    expect(requiredBytesOnDataVolume(req, true)).toBe(BLOCKING);
    const res = checkStorageSpace(req, { dataFreeBytes: BLOCKING - 1, homeFreeBytes: null, sameVolume: true });
    expect(res).toEqual({ ok: false, volume: "data", availableBytes: BLOCKING - 1, requiredBytes: BLOCKING });
    expect(checkStorageSpace(req, { dataFreeBytes: BLOCKING, homeFreeBytes: null, sameVolume: true })).toEqual({ ok: true });
  });

  it("disque inconnu : prudence, les lignes bloquantes des deux disques sont comptées sur le dossier de données", () => {
    expect(requiredBytesOnDataVolume(req, null)).toBe(BLOCKING);
  });

  it("disques différents : le dossier personnel ne bloque jamais (GLiNER n'est pas bloquant)", () => {
    const online = computeStorageRequirement({ chatModel: ONLINE, library: "online" });
    expect(checkStorageSpace(online, { dataFreeBytes: PRAXIA_BASE_STORAGE_BYTES, homeFreeBytes: 10, sameVolume: false })).toEqual({
      ok: true,
    });
    expect(checkStorageSpace(req, { dataFreeBytes: 10, homeFreeBytes: null, sameVolume: false })).toMatchObject({ ok: false, volume: "data" });
  });

  it("modèle en ligne : un disque qui ne tiendrait pas un modèle local suffit", () => {
    const online = computeStorageRequirement({ chatModel: ONLINE, library: "online" });
    const space = { dataFreeBytes: 4 * GIB, homeFreeBytes: null, sameVolume: true };
    expect(checkStorageSpace(online, space)).toEqual({ ok: true });
    expect(checkStorageSpace(req, space).ok).toBe(false);
  });
});
