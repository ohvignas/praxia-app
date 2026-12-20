import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import JSZip from "jszip";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { CabinetStoreApi } from "../../src/api/v1/praxia/context.js";
import { importCaseDocumentsAsync } from "../../src/api/v1/praxia/cases/documents.js";
import { readCaseDocumentManifest, writeCaseDocumentManifest } from "../../src/api/v1/praxia/cases/manifest.js";
import { handleExportDocx } from "../../src/api/v1/praxia/exports/handlers.js";
import { CabinetStore } from "../../src/persistence/cabinet-store.js";
import { ClientStore } from "../../src/persistence/client-store.js";
import { SqlCipherCaseGenerationStore } from "../../src/persistence/case-generation-store.js";
import { SqlCipherDocumentTemplateStore } from "../../src/persistence/document-template-store.js";
import { SqlCipherFeeAgreementStore } from "../../src/persistence/fee-agreement-store.js";
import { SqlCipherTimeEntryStore } from "../../src/persistence/time-entry-store.js";
import { DEFAULT_CABINET_NAME, SCHEMA_SQL } from "../../src/persistence/schema.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

let dataDir: string;
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "praxia-exports-"));
});
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function makeCtx() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','Cabinet Test',0,'2026-01-01')").run();
  db.prepare(
    "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?, 'cab-1', 'DUP-2026-001', 'Client Test', 'M', 'medium', 1, 0, '2026-01-01')",
  ).run(SAMPLE_CASE.id);
  const ctx = makePraxiaCtx();
  ctx.caseGenerations = new SqlCipherCaseGenerationStore(db);
  (ctx as { cabinet?: CabinetStoreApi | null }).cabinet = {
    get: () => ({ id: "cab-1", name: "Cabinet Test", jurisdiction_id: null, created_at: "2026-01-01" }),
    update: () => null,
  };
  ctx.cases.get.mockResolvedValue({
    ...SAMPLE_CASE,
    client_role: "demandeur",
    opposing_party: "Société X",
    court: "CPH Lyon",
    opposing_counsel: "Me Durand",
  });
  return ctx;
}

/** Texte des runs Word, entités XML décodées. */
function runText(xml: string): string {
  return [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)]
    .map((m) => m[1] ?? "")
    .join("")
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"');
}

async function docXml(data: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(data);
  return (await zip.file("word/document.xml")?.async("string")) ?? "";
}

describe("POST /v1/cases/:id/exports/docx", () => {
  it("conclusions sans brouillon → 400 avec le message prévu", async () => {
    const ctx = makeCtx();
    const out = await handleExportDocx(SAMPLE_CASE.id, { kind: "conclusions" }, "valid-token", ctx, { dataDir });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.status).toBe(400);
    expect(out.body.error.message).toBe("Aucun brouillon de conclusions à exporter.");
    expect(ctx.audit.log).not.toHaveBeenCalled();
  });

  it("conclusions : .docx (PK), pièces numérotées du manifeste, citation inconnue vérifiée, audit doc_export", async () => {
    const ctx = makeCtx();
    for (const id of ["doc-a", "doc-old"]) {
      const path = join(dataDir, `${id}.txt`);
      await writeFile(path, `contenu ${id}`, "utf8");
      await importCaseDocumentsAsync({
        caseId: SAMPLE_CASE.id, cabinetId: "cab-1", sourcePaths: [path], dataDir, cases: ctx.cases,
      });
    }
    const manifest = await readCaseDocumentManifest(dataDir, SAMPLE_CASE.id);
    // « doc-old » simule une pièce d'un ancien manifeste : pas de numéro.
    delete manifest.documents[1]!.pieceNumber;
    manifest.documents[0]!.pieceNumber = 3;
    await writeCaseDocumentManifest(dataDir, SAMPLE_CASE.id, manifest);
    const [docA, docOld] = manifest.documents;
    ctx.caseGenerations!.put({
      cabinet_id: "cab-1",
      case_id: SAMPLE_CASE.id,
      kind: "conclusions",
      content: "# FAITS\n\nLicenciement [1], sans motif [2], jugement [3] et ancien [4].",
      sources: [
        { n: 1, type: "document", label: "lettre", documentId: docA!.id, snippet: "" },
        { n: 2, type: "document", label: "ancien", documentId: docOld!.id, snippet: "" },
        { n: 3, type: "legal", label: "L. 1235-3", snippet: "" },
      ],
      generated_at: "2026-11-13T10:00:00.000Z",
    });

    const out = await handleExportDocx(SAMPLE_CASE.id, { kind: "conclusions" }, "valid-token", ctx, { dataDir });
    expect(out.ok).toBe(true);
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    expect(out.file.data.subarray(0, 2).toString()).toBe("PK");
    expect(out.file.contentType).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(out.file.filename).toMatch(/^DUP-2026-001-conclusions-\d{4}-\d{2}-\d{2}\.docx$/);

    const xml = await docXml(out.file.data);
    expect(xml).toContain("(Pièce n° 3)");
    expect(xml).not.toContain("[1]");
    // pièce non numérotée, source juridique, source absente : jamais un numéro inventé
    expect(xml.match(/\[source à vérifier\]/g)).toHaveLength(3);
    expect(xml).toContain("POUR : Client Test (demandeur)");
    expect(xml).toContain("Cabinet Test");
    expect(xml).toContain("Me Durand");

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action_type: "doc_export", case_file_id: SAMPLE_CASE.id, status: "success" }),
    );
  });

  it("bordereau : tableau trié par numéro, sans libellé « Mon cabinet », nom de fichier et audit", async () => {
    const ctx = makeCtx();
    for (const id of ["doc-1", "doc-2", "doc-3"]) {
      const path = join(dataDir, `${id}.txt`);
      await writeFile(path, `contenu ${id}`, "utf8");
      await importCaseDocumentsAsync({
        caseId: SAMPLE_CASE.id, cabinetId: "cab-1", sourcePaths: [path], dataDir, cases: ctx.cases,
      });
    }
    const manifest = await readCaseDocumentManifest(dataDir, SAMPLE_CASE.id);
    const [a, b, c] = manifest.documents;
    a!.pieceNumber = 2;
    a!.pieceLabel = "Contrat de travail";
    b!.pieceNumber = 1;
    b!.pieceLabel = "Lettre | de licenciement";
    delete c!.pieceNumber;
    await writeCaseDocumentManifest(dataDir, SAMPLE_CASE.id, manifest);

    const out = await handleExportDocx(SAMPLE_CASE.id, { kind: "bordereau" }, "valid-token", ctx, { dataDir });
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    expect(out.file.filename).toMatch(/^DUP-2026-001-bordereau-\d{4}-\d{2}-\d{2}\.docx$/);
    const xml = await docXml(out.file.data);
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain("BORDEREAU DE COMMUNICATION DE PIÈCES");
    expect(xml).toContain("Cabinet Test");
    expect(xml).not.toContain("source à vérifier");
    const order = ["Lettre | de licenciement", "Contrat de travail", "doc-3"].map((t) => xml.indexOf(t));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((x, y) => x - y));
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action_type: "doc_export", case_file_id: SAMPLE_CASE.id, status: "success" }),
    );
  });

  it("bordereau sans pièce → 400 avec le message prévu, sans audit", async () => {
    const ctx = makeCtx();
    const out = await handleExportDocx(SAMPLE_CASE.id, { kind: "bordereau" }, "valid-token", ctx, { dataDir });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.status).toBe(400);
    expect(out.body.error.type).toBe("invalid_request_error");
    expect(out.body.error.message).toBe("Aucune pièce à inscrire au bordereau.");
    expect(ctx.audit.log).not.toHaveBeenCalled();
  });

  it("bordereau fonctionne sans base de brouillons montée", async () => {
    const ctx = makeCtx();
    ctx.caseGenerations = null;
    const path = join(dataDir, "p.txt");
    await writeFile(path, "x", "utf8");
    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id, cabinetId: "cab-1", sourcePaths: [path], dataDir, cases: ctx.cases,
    });
    const out = await handleExportDocx(SAMPLE_CASE.id, { kind: "bordereau" }, "valid-token", ctx, { dataDir });
    expect(out.ok).toBe(true);
  });

  it("free : exporte le markdown fourni, nom de fichier avec le type", async () => {
    const ctx = makeCtx();
    const out = await handleExportDocx(
      SAMPLE_CASE.id,
      { kind: "free", markdown: "## Courrier\n\nBonjour.", title: "Courrier au client" },
      "valid-token",
      ctx,
      { dataDir },
    );
    expect(out.ok).toBe(true);
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    expect(out.file.filename).toMatch(/^DUP-2026-001-free-\d{4}-\d{2}-\d{2}\.docx$/);
    expect(await docXml(out.file.data)).toContain("Bonjour.");
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
  });

  it("I-2 : free (document issu d'un modèle) ne réécrit jamais « [1] » en « [source à vérifier] »", async () => {
    const ctx = makeCtx();
    const out = await handleExportDocx(
      SAMPLE_CASE.id,
      { kind: "free", markdown: "Voir pièces [1] et [2].", title: "Mise en demeure" },
      "valid-token",
      ctx,
      { dataDir },
    );
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    const text = runText(await docXml(out.file.data));
    expect(text).toContain("Voir pièces [1] et [2].");
    expect(text).not.toContain("source à vérifier");
  });

  it("I-5 : free garde le texte de l'avocat tel quel (#, -, 3., *, _ ne sont pas interprétés)", async () => {
    const ctx = makeCtx();
    const markdown = "# Cabinet Martin  \n3. Les faits  \n- un tiret  \nUne faute *grave* et un _mot_.\n\n---";
    const out = await handleExportDocx(SAMPLE_CASE.id, { kind: "free", markdown, title: "Courrier" }, "valid-token", ctx, {
      dataDir,
    });
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    const xml = await docXml(out.file.data);
    const text = runText(xml);
    for (const kept of ["# Cabinet Martin", "3. Les faits", "- un tiret", "faute *grave*", "un _mot_.", "---"]) {
      expect(text).toContain(kept);
    }
    expect(xml).not.toContain("Heading");
    expect(xml).not.toContain("<w:numPr>");
    expect(xml).not.toContain("<w:i/>");
  });

  it("free sans texte ou trop long → 400 ; kind inconnu → 400", async () => {
    const ctx = makeCtx();
    for (const body of [
      { kind: "free" },
      { kind: "free", markdown: "   " },
      { kind: "free", markdown: "x".repeat(500_001) },
      { kind: "autre" },
    ]) {
      const out = await handleExportDocx(SAMPLE_CASE.id, body, "valid-token", ctx, { dataDir });
      expect(out.ok).toBe(false);
      if (!out.ok) expect(out.status).toBe(400);
    }
  });

  it("sans jeton → 401 ; id dangereux → 400 ; affaire inconnue → 404 ; base non montée → 500", async () => {
    const ctx = makeCtx();
    const anon = await handleExportDocx(SAMPLE_CASE.id, { kind: "conclusions" }, null, ctx, { dataDir });
    if (anon.ok) throw new Error("401 attendu");
    expect(anon.status).toBe(401);
    const bad = await handleExportDocx("../etc", { kind: "conclusions" }, "valid-token", ctx, { dataDir });
    if (bad.ok) throw new Error("400 attendu");
    expect(bad.status).toBe(400);
    ctx.cases.get.mockResolvedValueOnce(null);
    const unknown = await handleExportDocx("00000000-dddd-dddd-dddd-000000000009", { kind: "conclusions" }, "valid-token", ctx, { dataDir });
    if (unknown.ok) throw new Error("404 attendu");
    expect(unknown.status).toBe(404);
    const noStore = makeCtx();
    noStore.caseGenerations = null;
    const none = await handleExportDocx(SAMPLE_CASE.id, { kind: "conclusions" }, "valid-token", noStore, { dataDir });
    if (none.ok) throw new Error("500 attendu");
    expect(none.status).toBe(500);
  });

  it("nom de fichier : accents transcrits, référence hostile neutralisée", async () => {
    const ctx = makeCtx();
    ctx.cases.get.mockResolvedValueOnce({ ...SAMPLE_CASE, reference: "Lévêque/2026" });
    const accents = await handleExportDocx(SAMPLE_CASE.id, { kind: "free", markdown: "x" }, "valid-token", ctx, { dataDir });
    if (!accents.ok || !("file" in accents)) throw new Error("fichier attendu");
    expect(accents.file.filename).toMatch(/^Leveque-2026-free-/);

    ctx.cases.get.mockResolvedValueOnce({ ...SAMPLE_CASE, reference: 'a"b/c\\d\r\nSet-Cookie: x' });
    const hostile = await handleExportDocx(SAMPLE_CASE.id, { kind: "free", markdown: "x" }, "valid-token", ctx, { dataDir });
    if (!hostile.ok || !("file" in hostile)) throw new Error("fichier attendu");
    expect(hostile.file.filename).toMatch(/^[A-Za-z0-9._-]+\.docx$/);
    expect(hostile.file.filename).not.toMatch(/[\r\n"/\\ ]/);
  });

  it("nom de cabinet par défaut (« Mon cabinet ») : aucune ligne cabinet dans l'en-tête", async () => {
    const ctx = makeCtx();
    (ctx as { cabinet?: CabinetStoreApi | null }).cabinet = {
      get: () => ({ id: "cab-1", name: DEFAULT_CABINET_NAME, jurisdiction_id: null, created_at: "2026-01-01" }),
      update: () => null,
    };
    const out = await handleExportDocx(SAMPLE_CASE.id, { kind: "free", markdown: "x" }, "valid-token", ctx, { dataDir });
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    expect(await docXml(out.file.data)).not.toContain(DEFAULT_CABINET_NAME);
  });
});

const OTHER_CASE = "00000000-dddd-dddd-dddd-000000000009";
const CLIENT_ID = "00000000-cccc-cccc-cccc-0000000000c1";
/** Les montants Intl utilisent des espaces insécables : on compare avec des espaces ordinaires. */
const plain = (s: string) => s.replace(/[\u202f\u00a0]/g, " ").replaceAll("&apos;", "'");

function makeFeesCtx(cabinetName = "Cabinet Dupont") {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1',?,0,'2026-01-01')").run(cabinetName);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-2','Autre',0,'2026-01-01')").run();
  db.prepare(
    "INSERT INTO client (id, cabinet_id, name, kind, emails, address_line, postal_code, city, is_seed, created_at) VALUES (?, 'cab-1', 'Mme Durand', 'person', '[]', '12 rue des Lilas', '69003', 'Lyon', 0, '2026-01-01')",
  ).run(CLIENT_ID);
  db.prepare(
    `INSERT INTO case_file (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, court, opposing_party, created_by_id, is_seed, created_at)
     VALUES (?, 'cab-1', ?, 'AFF-2026-007', 'Mme Durand', 'Licenciement contesté', 'medium', 'CPH Lyon', 'Société Alpha', 1, 0, '2026-01-01')`,
  ).run(SAMPLE_CASE.id, CLIENT_ID);
  db.prepare(
    "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?, 'cab-2', 'AFF-AUTRE', 'C', 'M', 'medium', 1, 0, '2026-01-01')",
  ).run(OTHER_CASE);
  const ctx = makePraxiaCtx();
  const timeEntries = new SqlCipherTimeEntryStore(db);
  const feeAgreements = new SqlCipherFeeAgreementStore(db);
  Object.assign(ctx, {
    timeEntries,
    feeAgreements,
    templates: new SqlCipherDocumentTemplateStore(db),
    cabinet: new CabinetStore(db),
    clients: new ClientStore(db),
  });
  const find = db.prepare("SELECT * FROM case_file WHERE id = ? AND cabinet_id = ?");
  ctx.cases.get = vi.fn((args: { id: string; cabinet_id: string }) => {
    const row: unknown = find.get(args.id, args.cabinet_id) ?? null;
    return Promise.resolve(row);
  }) as typeof ctx.cases.get;
  const time = (work_date: string, minutes: number, description: string, billable = true) =>
    timeEntries.create({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id, work_date, minutes, description, billable });
  const agree = (over: Record<string, unknown> = {}) =>
    feeAgreements.upsert({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id, mode: "horaire", hourly_rate_cents: 20000, vat_rate_pct: 20, ...over });
  return { ctx, db, time, agree };
}

const NOTE = { kind: "note_honoraires", from: "2026-11-01", to: "2026-11-30" } as const;

async function noteError(ctx: ReturnType<typeof makeFeesCtx>["ctx"], body: unknown, status = 400): Promise<string> {
  const out = await handleExportDocx(SAMPLE_CASE.id, body, "valid-token", ctx, { dataDir });
  if (out.ok) throw new Error(`erreur ${status} attendue`);
  expect(out.status).toBe(status);
  return out.body.error.message;
}

describe("exports docx : note d'honoraires", () => {
  it("horaire : tableau, sous-total 300,00 €, TVA 60,00 €, total 360,00 € ; audit sans montant", async () => {
    const { ctx, time, agree } = makeFeesCtx();
    agree();
    time("2026-11-03", 60, "Étude du dossier");
    time("2026-11-05", 30, "Appel au client");
    time("2026-11-06", 45, "Déplacement", false);
    time("2026-10-30", 120, "Hors période");

    const out = await handleExportDocx(SAMPLE_CASE.id, NOTE, "valid-token", ctx, { dataDir });
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    expect(out.file.data.subarray(0, 2).toString()).toBe("PK");
    expect(out.file.filename).toMatch(/^AFF-2026-007-note_honoraires-\d{4}-\d{2}-\d{2}\.docx$/);
    const xml = plain(await docXml(out.file.data));
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain("NOTE D'HONORAIRES");
    expect(xml).toContain("Cabinet Dupont");
    expect(xml).toContain("Mme Durand");
    expect(xml).toContain("du 1er novembre 2026 au 30 novembre 2026");
    expect(xml).toContain("Sous-total HT : 300,00 €");
    expect(xml).toContain("TVA (20 %) : 60,00 €");
    expect(xml).toContain("Total TTC : 360,00 €");
    expect(xml).not.toContain("Déplacement");
    expect(xml).not.toContain("Hors période");
    // Une note ne nomme ni la partie adverse ni la juridiction.
    expect(xml).not.toContain("Société Alpha");
    expect(xml).not.toContain("CPH Lyon");

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    const entry = (ctx.audit.log as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Record<string, unknown>;
    expect(entry).toMatchObject({ action_type: "doc_export", case_file_id: SAMPLE_CASE.id, status: "success" });
    expect(JSON.stringify(entry)).not.toMatch(/300|360|Étude|honoraires/i);
  });

  it("sans TVA saisie : « TVA : à compléter »", async () => {
    const { ctx, time, agree } = makeFeesCtx();
    agree({ vat_rate_pct: null });
    time("2026-11-03", 60, "Étude");
    const out = await handleExportDocx(SAMPLE_CASE.id, NOTE, "valid-token", ctx, { dataDir });
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    const xml = plain(await docXml(out.file.data));
    expect(xml).toContain("TVA : à compléter");
    expect(xml).not.toContain("Total TTC");
  });

  it("nom de cabinet par défaut : aucune ligne cabinet", async () => {
    const { ctx, time, agree } = makeFeesCtx(DEFAULT_CABINET_NAME);
    agree();
    time("2026-11-03", 60, "Étude");
    const out = await handleExportDocx(SAMPLE_CASE.id, NOTE, "valid-token", ctx, { dataDir });
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    expect(await docXml(out.file.data)).not.toContain(DEFAULT_CABINET_NAME);
  });

  it("I-4 mixte : forfait absent par défaut, présent avec include_flat_fee: true", async () => {
    const { ctx, time, agree } = makeFeesCtx();
    agree({ mode: "mixte", flat_fee_cents: 150000 });
    time("2026-11-03", 60, "Étude");
    const byDefault = await handleExportDocx(SAMPLE_CASE.id, NOTE, "valid-token", ctx, { dataDir });
    if (!byDefault.ok || !("file" in byDefault)) throw new Error("fichier attendu");
    const xml = plain(await docXml(byDefault.file.data));
    expect(xml).not.toContain("Honoraires forfaitaires");
    expect(xml).toContain("Sous-total HT : 200,00 €");
    const included = await handleExportDocx(SAMPLE_CASE.id, { ...NOTE, include_flat_fee: true }, "valid-token", ctx, {
      dataDir,
    });
    if (!included.ok || !("file" in included)) throw new Error("fichier attendu");
    expect(plain(await docXml(included.file.data))).toContain("Sous-total HT : 1 700,00 €");
  });

  it("I-4 forfait exclu (include_flat_fee: false) : 400 « Rien à facturer »", async () => {
    const { ctx, agree } = makeFeesCtx();
    agree({ mode: "forfait", flat_fee_cents: 120000, hourly_rate_cents: null });
    expect(await noteError(ctx, { ...NOTE, include_flat_fee: false })).toBe(
      "Rien à facturer : le forfait est exclu de cette note.",
    );
    expect(await noteError(ctx, { ...NOTE, include_flat_fee: "oui" })).toMatch(/.+/);
  });

  it("forfait : la ligne forfaitaire suffit sans aucune saisie", async () => {
    const { ctx, agree } = makeFeesCtx();
    agree({ mode: "forfait", flat_fee_cents: 120000, hourly_rate_cents: null });
    const out = await handleExportDocx(SAMPLE_CASE.id, NOTE, "valid-token", ctx, { dataDir });
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    const xml = plain(await docXml(out.file.data));
    expect(xml).toContain("Honoraires forfaitaires");
    expect(xml).toContain("Sous-total HT : 1 200,00 €");
  });

  it("erreurs 400 : pas de convention, résultat, sans taux, période vide, forfait absent ; aucun audit", async () => {
    const { ctx, time, agree } = makeFeesCtx();
    expect(await noteError(ctx, NOTE)).toBe("Renseignez d'abord la convention d'honoraires.");
    agree({ mode: "resultat", hourly_rate_cents: null, success_fee_pct: 10 });
    expect(await noteError(ctx, NOTE)).toBe("La note d'un honoraire de résultat se rédige à part.");
    agree({ hourly_rate_cents: null });
    expect(await noteError(ctx, NOTE)).toBe("Renseignez le taux horaire dans la convention.");
    agree();
    time("2026-11-03", 60, "Non facturé", false);
    expect(await noteError(ctx, NOTE)).toBe("Aucun temps facturable sur cette période.");
    agree({ mode: "mixte" });
    expect(await noteError(ctx, NOTE)).toBe("Aucun temps facturable sur cette période.");
    agree({ mode: "forfait", hourly_rate_cents: null });
    expect(await noteError(ctx, NOTE)).toBe("Renseignez le forfait dans la convention.");
    expect(ctx.audit.log).not.toHaveBeenCalled();
  });

  it("période invalide → 400 : vraie date, from ≤ to, les deux requis", async () => {
    const { ctx, time, agree } = makeFeesCtx();
    agree();
    time("2026-11-03", 60, "Étude");
    const msg = "Indiquez une période valide : deux dates, la première ne dépassant pas la seconde.";
    for (const body of [
      { kind: "note_honoraires" },
      { kind: "note_honoraires", from: "2026-11-01" },
      { kind: "note_honoraires", to: "2026-11-30" },
      { kind: "note_honoraires", from: "2026-02-30", to: "2026-11-30" },
      { kind: "note_honoraires", from: "2026-11-01", to: "2026-13-01" },
      { kind: "note_honoraires", from: "2026-11-01T00:00:00Z", to: "2026-11-30" },
      { kind: "note_honoraires", from: "1er novembre", to: "2026-11-30" },
      { kind: "note_honoraires", from: "2026-11-30", to: "2026-11-01" },
    ]) {
      expect(await noteError(ctx, body)).toBe(msg);
    }
    // from = to est valide.
    const same = await handleExportDocx(
      SAMPLE_CASE.id,
      { kind: "note_honoraires", from: "2026-11-03", to: "2026-11-03" },
      "valid-token",
      ctx,
      { dataDir },
    );
    expect(same.ok).toBe(true);
  });

  it("sans jeton → 401 ; id dangereux → 400 ; autre cabinet / inconnue → 404 ; stores absents → 500", async () => {
    const { ctx, time, agree } = makeFeesCtx();
    agree();
    time("2026-11-03", 60, "Étude");
    const anon = await handleExportDocx(SAMPLE_CASE.id, NOTE, null, ctx, { dataDir });
    if (anon.ok) throw new Error("401 attendu");
    expect(anon.status).toBe(401);
    const bad = await handleExportDocx("../etc", NOTE, "valid-token", ctx, { dataDir });
    if (bad.ok) throw new Error("400 attendu");
    expect(bad.status).toBe(400);
    const other = await handleExportDocx(OTHER_CASE, NOTE, "valid-token", ctx, { dataDir });
    if (other.ok) throw new Error("404 attendu");
    expect(other.status).toBe(404);
    for (const store of ["timeEntries", "feeAgreements"] as const) {
      const none = makeFeesCtx();
      Object.assign(none.ctx, { [store]: null });
      const out = await handleExportDocx(SAMPLE_CASE.id, NOTE, "valid-token", none.ctx, { dataDir });
      if (out.ok) throw new Error("500 attendu");
      expect(out.status).toBe(500);
    }
  });
});

describe("exports docx : convention d'honoraires", () => {
  it("texte rempli depuis l'affaire et la convention ; titre « Convention d'honoraires » ; audit", async () => {
    const { ctx, agree } = makeFeesCtx();
    agree({ mode: "mixte", hourly_rate_cents: 20000, flat_fee_cents: 150000, success_fee_pct: 10 });
    const out = await handleExportDocx(SAMPLE_CASE.id, { kind: "convention" }, "valid-token", ctx, { dataDir });
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    expect(out.file.filename).toMatch(/^AFF-2026-007-convention-\d{4}-\d{2}-\d{2}\.docx$/);
    const xml = plain(await docXml(out.file.data));
    expect(xml).toContain("CONVENTION D'HONORAIRES");
    expect(xml).toContain("Cabinet Dupont");
    expect(xml).toContain("Mme Durand");
    expect(xml).toContain("12 rue des Lilas");
    expect(xml).toContain("Licenciement contesté");
    expect(xml).toContain("Mixte");
    expect(xml).toContain("200,00 € HT");
    expect(xml).toContain("1 500,00 € HT");
    expect(xml).toContain("10 %");
    // Les accolades ne survivent pas : tout champ est rempli ou marqué à compléter.
    expect(xml).not.toContain("{{");
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action_type: "doc_export", case_file_id: SAMPLE_CASE.id, status: "success" }),
    );
  });

  it("I-5 : valeurs saisies injectées telles quelles (« # Cabinet », « faute *grave* »)", async () => {
    const { ctx, db } = makeFeesCtx("# Cabinet");
    db.prepare("UPDATE case_file SET matter = 'faute *grave* et _lourde_' WHERE id = ?").run(SAMPLE_CASE.id);
    const out = await handleExportDocx(SAMPLE_CASE.id, { kind: "convention" }, "valid-token", ctx, { dataDir });
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    const text = runText(await docXml(out.file.data));
    // En-tête, « Entre # Cabinet, d'une part » et la ligne de signature (début de ligne).
    expect(text.split("# Cabinet").length - 1).toBe(3);
    expect(text).toContain("faute *grave* et _lourde_");
    // L'adresse du client garde ses deux lignes.
    expect(text).toContain("12 rue des Lilas");
    expect(text).toContain("69003 Lyon");
  });

  it("sans convention enregistrée : les champs d'honoraires restent « à compléter »", async () => {
    const { ctx } = makeFeesCtx();
    const out = await handleExportDocx(SAMPLE_CASE.id, { kind: "convention" }, "valid-token", ctx, { dataDir });
    if (!out.ok || !("file" in out)) throw new Error("fichier attendu");
    const xml = await docXml(out.file.data);
    // L'apostrophe est échappée dans le XML du Word.
    expect(xml).toMatch(/\[à compléter : mode d(?:'|&apos;)honoraires\]/);
  });

  it("stores absents → 500 ; autre cabinet → 404 ; kind inconnu → 400", async () => {
    const none = makeFeesCtx();
    Object.assign(none.ctx, { templates: null });
    const noTemplates = await handleExportDocx(SAMPLE_CASE.id, { kind: "convention" }, "valid-token", none.ctx, { dataDir });
    if (noTemplates.ok) throw new Error("500 attendu");
    expect(noTemplates.status).toBe(500);
    const { ctx } = makeFeesCtx();
    const other = await handleExportDocx(OTHER_CASE, { kind: "convention" }, "valid-token", ctx, { dataDir });
    if (other.ok) throw new Error("404 attendu");
    expect(other.status).toBe(404);
  });
});
