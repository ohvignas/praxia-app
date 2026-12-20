import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  importCaseDocumentsAsync,
  listCaseDocuments,
  removeCaseDocument,
} from "../../../src/api/v1/praxia/cases/documents.js";
import {
  handleReorderPieces,
  handleUpdatePiece,
} from "../../../src/api/v1/praxia/cases/handlers.js";
import {
  readCaseDocumentManifest,
  updateCaseDocumentManifest,
} from "../../../src/api/v1/praxia/cases/manifest.js";
import { makePraxiaCtx, SAMPLE_CASE } from "../_fixtures.js";

beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "praxia-numbering-"));
  tempDirs.push(dir);
  return dir;
}
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { force: true, recursive: true })));
});

const CASE_ID = SAMPLE_CASE.id;

async function source(name: string, text: string): Promise<string> {
  const dir = await tempDir();
  const path = join(dir, name);
  await writeFile(path, text, "utf8");
  return path;
}

function importOne(dataDir: string, ctx: ReturnType<typeof makePraxiaCtx>, path: string) {
  return importCaseDocumentsAsync({
    caseId: CASE_ID,
    cabinetId: "cab-1",
    sourcePaths: [path],
    dataDir,
    cases: ctx.cases,
  });
}

async function importThree(dataDir: string, ctx: ReturnType<typeof makePraxiaCtx>) {
  await importOne(dataDir, ctx, await source("a.txt", "alpha"));
  await importOne(dataDir, ctx, await source("b.txt", "bravo"));
  await importOne(dataDir, ctx, await source("c.txt", "charlie"));
  return (await readCaseDocumentManifest(dataDir, CASE_ID)).documents;
}

const opts = (dataDir: string) => ({ dataDir });

describe("numérotation des pièces", () => {
  it("deux imports simultanés reçoivent des numéros distincts", async () => {
    const dataDir = await tempDir();
    const ctx = makePraxiaCtx();
    const [p1, p2] = [await source("un.txt", "premier"), await source("deux.txt", "second")];
    await Promise.all([importOne(dataDir, ctx, p1), importOne(dataDir, ctx, p2)]);
    const docs = (await readCaseDocumentManifest(dataDir, CASE_ID)).documents;
    expect(docs.map((d) => d.pieceNumber).sort()).toEqual([1, 2]);
  });

  it("l'intitulé par défaut est le nom sans extension", async () => {
    const dataDir = await tempDir();
    const ctx = makePraxiaCtx();
    const res = await importOne(dataDir, ctx, await source("contrat.v2.txt", "x"));
    expect(res.data[0]).toMatchObject({ piece_number: 1, piece_label: "contrat.v2" });
  });

  it("un ancien manifeste sans numéros est numéroté 1..n dans l'ordre du tableau et écrit", async () => {
    const dataDir = await tempDir();
    const ctx = makePraxiaCtx();
    const docs = await importThree(dataDir, ctx);
    await updateCaseDocumentManifest(dataDir, CASE_ID, (m) => {
      for (const d of m.documents) {
        delete d.pieceNumber;
        delete d.pieceLabel;
      }
    });
    expect((await readCaseDocumentManifest(dataDir, CASE_ID)).documents.every((d) => d.pieceNumber === undefined)).toBe(true);

    const listed = await listCaseDocuments({ caseId: CASE_ID, cabinetId: "cab-1", dataDir, cases: ctx.cases });
    expect(listed.data.map((d) => [d.id, d.piece_number])).toEqual(docs.map((d, i) => [d.id, i + 1]));
    const persisted = (await readCaseDocumentManifest(dataDir, CASE_ID)).documents;
    expect(persisted.map((d) => d.pieceNumber)).toEqual([1, 2, 3]);
  });

  it("supprimer la pièce 2 sur 3 ne renumérote pas ; un nouvel import prend max+1", async () => {
    const dataDir = await tempDir();
    const ctx = makePraxiaCtx();
    const docs = await importThree(dataDir, ctx);
    await removeCaseDocument({ caseId: CASE_ID, cabinetId: "cab-1", documentId: docs[1]!.id, dataDir, cases: ctx.cases });
    const rest = (await readCaseDocumentManifest(dataDir, CASE_ID)).documents;
    expect(rest.map((d) => d.pieceNumber)).toEqual([1, 3]);
    await importOne(dataDir, ctx, await source("d.txt", "delta"));
    const after = (await readCaseDocumentManifest(dataDir, CASE_ID)).documents;
    expect(after.map((d) => d.pieceNumber)).toEqual([1, 3, 4]);
  });

  it("« Renuméroter » (reorder) donne 1..n dans l'ordre demandé", async () => {
    const dataDir = await tempDir();
    const ctx = makePraxiaCtx();
    const docs = await importThree(dataDir, ctx);
    await removeCaseDocument({ caseId: CASE_ID, cabinetId: "cab-1", documentId: docs[1]!.id, dataDir, cases: ctx.cases });
    const out = await handleReorderPieces(CASE_ID, { order: [docs[2]!.id, docs[0]!.id] }, "valid-token", ctx, opts(dataDir));
    expect(out.ok).toBe(true);
    const m = (await readCaseDocumentManifest(dataDir, CASE_ID)).documents;
    expect(m.find((d) => d.id === docs[2]!.id)?.pieceNumber).toBe(1);
    expect(m.find((d) => d.id === docs[0]!.id)?.pieceNumber).toBe(2);
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action_type: "config_change", case_file_id: CASE_ID }),
    );
  });

  it("order qui omet ou duplique un id, ou en invente un : 400", async () => {
    const dataDir = await tempDir();
    const ctx = makePraxiaCtx();
    const docs = await importThree(dataDir, ctx);
    const [a, b, c] = docs.map((d) => d.id) as [string, string, string];
    for (const order of [[a, b], [a, a, b, c], [a, b, c, "d".repeat(64)], []]) {
      const out = await handleReorderPieces(CASE_ID, { order }, "valid-token", ctx, opts(dataDir));
      expect(out.ok).toBe(false);
      expect(out.status).toBe(400);
    }
    const unchanged = (await readCaseDocumentManifest(dataDir, CASE_ID)).documents;
    expect(unchanged.map((d) => d.pieceNumber)).toEqual([1, 2, 3]);
  });

  it("PATCH : modifie l'intitulé ; un intitulé vide revient au nom du fichier", async () => {
    const dataDir = await tempDir();
    const ctx = makePraxiaCtx();
    const docs = await importThree(dataDir, ctx);
    const id = docs[0]!.id;
    const ok = await handleUpdatePiece(CASE_ID, id, { pieceLabel: "  Bail commercial du 3 mars  " }, "valid-token", ctx, opts(dataDir));
    expect(ok).toMatchObject({ ok: true, body: { piece_label: "Bail commercial du 3 mars", piece_number: 1 } });
    const reset = await handleUpdatePiece(CASE_ID, id, { pieceLabel: "" }, "valid-token", ctx, opts(dataDir));
    expect(reset).toMatchObject({ ok: true, body: { piece_label: "a" } });
  });

  it("PATCH : refuse un numéro déjà pris, un corps vide, un id inconnu ou un numéro invalide", async () => {
    const dataDir = await tempDir();
    const ctx = makePraxiaCtx();
    const docs = await importThree(dataDir, ctx);
    const id = docs[0]!.id;
    expect((await handleUpdatePiece(CASE_ID, id, { pieceNumber: 2 }, "valid-token", ctx, opts(dataDir))).status).toBe(400);
    expect((await handleUpdatePiece(CASE_ID, id, {}, "valid-token", ctx, opts(dataDir))).status).toBe(400);
    expect((await handleUpdatePiece(CASE_ID, id, { pieceNumber: 0 }, "valid-token", ctx, opts(dataDir))).status).toBe(400);
    expect((await handleUpdatePiece(CASE_ID, "e".repeat(64), { pieceNumber: 9 }, "valid-token", ctx, opts(dataDir))).status).toBe(404);
    const ok = await handleUpdatePiece(CASE_ID, id, { pieceNumber: 7 }, "valid-token", ctx, opts(dataDir));
    expect(ok).toMatchObject({ ok: true, body: { piece_number: 7 } });
  });

  it("affaire inconnue : 404", async () => {
    const dataDir = await tempDir();
    const ctx = makePraxiaCtx();
    const out = await handleReorderPieces("00000000-aaaa-aaaa-aaaa-0000000000ff", { order: [] }, "valid-token", ctx, opts(dataDir));
    expect(out.status).toBe(404);
  });
});
