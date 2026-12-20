import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importCaseDocuments } from "../../../src/api/v1/praxia/cases/documents";
import { readCaseDocumentManifest, writeCaseDocumentManifest } from "../../../src/api/v1/praxia/cases/manifest";

import { liveAgentToolDeps, liveDeepResearchTool } from "../../../src/api/v1/praxia/agent/deps-live";
import type { PraxiaEvidenceHit } from "../../../src/api/v1/praxia/cases/document-model";
import type { CaseDocumentSummary } from "../../../src/api/v1/praxia/types";
import type { PraxiaIdentity } from "../../../src/api/v1/praxia/context";
import { makePraxiaCtx, SAMPLE_CASE } from "../_fixtures.js";

// SÉCURITÉ (A1) : on espionne l'évidence documentaire (index FTS partagé, sans
// colonne cabinet) pour PROUVER qu'elle n'est jamais interrogée quand le dossier
// n'appartient pas au cabinet de l'identité.
const { retrieve } = vi.hoisted(() => ({
  retrieve: vi.fn((): Promise<PraxiaEvidenceHit[]> => Promise.resolve([])),
}));
vi.mock("../../../src/api/v1/praxia/cases/document-evidence", () => ({
  createCaseDocumentEvidence: () => ({ retrieve }),
}));

const IDENTITY: PraxiaIdentity = { userId: 42, cabinetId: "cab-1", isAdmin: false };
/** Dossier valide côté format, mais appartenant à un AUTRE cabinet (cases.get → null). */
const FOREIGN_CASE_ID = "00000000-ffff-ffff-ffff-000000000099";

describe("liveDeepResearchTool — isolation cabinet (IDOR)", () => {
  it("dossier d'un autre cabinet → résultat vide, AUCUNE lecture de l'index documentaire", async () => {
    const ctx = makePraxiaCtx(); // cases.get → null pour tout id ≠ SAMPLE_CASE.id
    ctx.llm.chat.mockResolvedValue({
      message: { role: "assistant", content: '{"query":"bail commercial"}' },
    });
    const run = liveDeepResearchTool({
      ctx,
      identity: IDENTITY,
      scope: { caseId: FOREIGN_CASE_ID },
      dataDir: tmpdir(),
    });

    const out = await run({ question: "analyse le bail" });

    expect(out).toEqual({ sources: [] });
    expect(retrieve).not.toHaveBeenCalled(); // l'index FTS partagé n'est jamais touché
    expect(ctx.llm.chat).not.toHaveBeenCalled(); // la boucle de recherche n'a pas démarré
  });

  it("dossier du cabinet → la boucle de recherche démarre normalement", async () => {
    const ctx = makePraxiaCtx();
    ctx.llm.chat.mockResolvedValue({ message: { role: "assistant", content: '{"stop":true}' } });
    const run = liveDeepResearchTool({
      ctx,
      identity: IDENTITY,
      scope: { caseId: SAMPLE_CASE.id },
      dataDir: tmpdir(),
    });

    const out = await run({ question: "analyse le bail" });

    expect(out).toEqual({ sources: [] });
    expect(ctx.llm.chat).toHaveBeenCalled(); // runDeepResearch a bien tourné
  });
});

function docSummary(id: string, name: string): CaseDocumentSummary {
  return {
    id,
    case_id: SAMPLE_CASE.id,
    name,
    size_bytes: 12,
    sha256: "abc",
    status: "queued",
    created_at: "2026-06-09T10:00:00.000Z",
    source_root_name: "upload",
    source_relative_path: name,
    normalized_path: null,
    normalization_engine: null,
    metadata_path: null,
    error: null,
    indexed_at: null,
    chunk_count: null,
    piece_number: 1,
    piece_label: name,
  };
}

function evidenceHit(over: Partial<PraxiaEvidenceHit>): PraxiaEvidenceHit {
  return {
    chunkId: "chunk-1",
    documentId: "doc-1",
    sourceLabel: "upload/piece.pdf",
    pageRange: null,
    headingPath: [],
    snippet: "extrait…",
    score: 1,
    retrievalMode: "fts5",
    ...over,
  };
}

describe("liveAgentToolDeps.searchDossiers — pièces citables (citation imposée)", () => {
  function makeDeps(ctx = makePraxiaCtx()) {
    return liveAgentToolDeps({
      ctx,
      identity: IDENTITY,
      bearer: "valid-token",
      documentOptions: { dataDir: tmpdir(), documents: { import: vi.fn(() => Promise.resolve({ data: [] })) } },
    });
  }

  it("chaque pièce expose sourceLabel/pageRange/headingPath + la citation [Pièce: … — p. …]", async () => {
    retrieve.mockClear();
    retrieve.mockResolvedValueOnce([
      evidenceHit({
        chunkId: "chunk-a",
        sourceLabel: "Conclusions adverses.pdf",
        pageRange: "3-5",
        headingPath: ["II. Discussion"],
      }),
      evidenceHit({ chunkId: "chunk-b", sourceLabel: "Note interne.md", pageRange: null }),
    ]);

    const hits = await makeDeps().searchDossiers({ query: "test" });

    expect(hits[0]?.pieces?.map((p) => p.citation)).toEqual([
      "[Pièce: Conclusions adverses.pdf — p. 3-5]",
      "[Pièce: Note interne.md]",
    ]);
    expect(hits[0]?.pieces?.[0]).toMatchObject({
      sourceLabel: "Conclusions adverses.pdf",
      pageRange: "3-5",
      headingPath: ["II. Discussion"],
    });
    // L'index des pièces n'est interrogé QUE pour des dossiers du cabinet (ids de cases.list).
    expect(retrieve).toHaveBeenCalledWith(expect.objectContaining({ caseId: SAMPLE_CASE.id }));
  });

  it("requête vide → liste des dossiers SANS interroger l'index des pièces", async () => {
    retrieve.mockClear();
    const hits = await makeDeps().searchDossiers({ query: "" });
    expect(hits.length).toBeGreaterThan(0);
    expect(retrieve).not.toHaveBeenCalled();
  });
});

describe("recherche agent branchée sur l'évidence du contexte (hybride + reranker)", () => {
  it("liveDeepResearchTool : ctx.caseDocumentEvidence présent → utilisé, jamais la fabrique FTS5 locale", async () => {
    retrieve.mockClear();
    const ctxRetrieve = vi.fn((): Promise<PraxiaEvidenceHit[]> => Promise.resolve([]));
    const ctx = makePraxiaCtx();
    ctx.caseDocumentEvidence = { retrieve: ctxRetrieve };
    ctx.llm.chat
      .mockResolvedValueOnce({ message: { role: "assistant", content: '{"query":"bail commercial"}' } })
      .mockResolvedValue({ message: { role: "assistant", content: '{"stop":true}' } });

    const run = liveDeepResearchTool({
      ctx,
      identity: IDENTITY,
      scope: { caseId: SAMPLE_CASE.id },
      dataDir: tmpdir(),
    });
    await run({ question: "analyse le bail" });

    expect(ctxRetrieve).toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
  });

  it("searchDossiers : ctx.caseDocumentEvidence présent → les pièces viennent de lui", async () => {
    retrieve.mockClear();
    const ctxRetrieve = vi.fn((): Promise<PraxiaEvidenceHit[]> =>
      Promise.resolve([evidenceHit({ sourceLabel: "Bail.pdf", pageRange: "12" })]),
    );
    const ctx = makePraxiaCtx();
    ctx.caseDocumentEvidence = { retrieve: ctxRetrieve };
    const deps = liveAgentToolDeps({
      ctx,
      identity: IDENTITY,
      bearer: "valid-token",
      documentOptions: { dataDir: tmpdir(), documents: { import: vi.fn(() => Promise.resolve({ data: [] })) } },
    });

    const hits = await deps.searchDossiers({ query: "test" });

    expect(hits[0]?.pieces?.[0]?.citation).toBe("[Pièce: Bail.pdf — p. 12]");
    expect(ctxRetrieve).toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
  });
});

describe("liveAgentToolDeps — deps email (recherche / lecture / envoi)", () => {
  function makeMailDeps() {
    const ctx = makePraxiaCtx();
    const deps = liveAgentToolDeps({
      ctx,
      identity: IDENTITY,
      bearer: "valid-token",
      documentOptions: { dataDir: tmpdir(), documents: { import: vi.fn(() => Promise.resolve({ data: [] })) } },
    });
    return { ctx, deps };
  }

  function seedThread(ctx: ReturnType<typeof makePraxiaCtx>) {
    const account = ctx.mail.createAccount({
      cabinet_id: "cab-1", provider: "imap", email: "cabinet@x.fr",
      display_name: "Cabinet", auth_blob: "{}",
    });
    const folder = ctx.mail.upsertFolder({
      account_id: account.id, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 1,
    });
    const thread = ctx.mail.upsertThread({
      account_id: account.id, folder_id: folder.id, remote_id: "T1",
      subject: "RE : Mémoire Exemple", snippet: "Maître, voici…",
      last_message_at: "2026-05-30T10:14:00.000Z", unread: true, has_attachments: false,
    });
    ctx.mail.upsertMessage({
      thread_id: thread.id, account_id: account.id, remote_id: "M1",
      from_name: "Me Berger", from_addr: "berger@x.fr", to_addrs: ["cabinet@x.fr"], cc_addrs: [],
      date: "2026-05-30T10:14:00.000Z", body_html: null, body_text: "Bonjour Maître,", seen: false,
    });
    return { account, thread };
  }

  it("searchEmails → hits scopés cabinet, `from` enrichi depuis le 1er message", async () => {
    const { ctx, deps } = makeMailDeps();
    const { thread } = seedThread(ctx);

    const hits = await deps.searchEmails!({ query: "Exemple" });

    expect(hits).toEqual([{
      threadId: thread.id,
      subject: "RE : Mémoire Exemple",
      snippet: "Maître, voici…",
      from: "Me Berger <berger@x.fr>",
      date: "2026-05-30T10:14:00.000Z",
      unread: true,
    }]);
  });

  it("readEmailThread → fil complet ; threadId inexistant dans la DB → null", async () => {
    const { ctx, deps } = makeMailDeps();
    const { thread } = seedThread(ctx);

    const detail = await deps.readEmailThread!({ threadId: thread.id });
    expect(detail).toEqual({
      subject: "RE : Mémoire Exemple",
      messages: [{ from: "Me Berger <berger@x.fr>", date: "2026-05-30T10:14:00.000Z", text: "Bonjour Maître," }],
    });

    expect(await deps.readEmailThread!({ threadId: "inexistant" })).toBeNull();
  });

  it("IDOR searchEmails — thread d'un autre cabinet non visible", async () => {
    const { ctx, deps } = makeMailDeps();

    // Seed cab-2 dans la même DB en mémoire : cabinet + compte + dossier + thread
    // dont le sujet contient "Exemple" pour matcher la query.
    interface RawDb { prepare(sql: string): { run(...args: unknown[]): unknown } }
    const db = (ctx.mail as unknown as { db: RawDb }).db;
    db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES (?, 'Cab2', 0, '2026-01-01T00:00:00.000Z')").run("cab-2");
    db.prepare("INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?, ?, 'CAB2-001', 'Client2', 'Affaire2', 'medium', 1, 0, '2026-01-01T00:00:00.000Z')").run("00000000-aaaa-aaaa-aaaa-000000000099", "cab-2");
    const acc2 = ctx.mail.createAccount({ cabinet_id: "cab-2", provider: "imap", email: "cab2@x.fr", display_name: "Cab2", auth_blob: "{}" });
    const fol2 = ctx.mail.upsertFolder({ account_id: acc2.id, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 });
    ctx.mail.upsertThread({ account_id: acc2.id, folder_id: fol2.id, remote_id: "T99", subject: "Dossier Exemple cab-2", snippet: "confidentiel", last_message_at: "2026-05-30T09:00:00.000Z", unread: false, has_attachments: false });

    // L'identité cab-1 cherche "Exemple" → ne doit pas voir le thread de cab-2
    const hits = await deps.searchEmails!({ query: "Exemple" });
    expect(hits.every((h) => !h.subject.includes("cab-2"))).toBe(true);
  });

  it("IDOR readEmailThread — threadId appartenant à cab-2 → null pour l'identité cab-1", async () => {
    const { ctx, deps } = makeMailDeps();

    // Seed cab-2 + thread
    interface RawDb { prepare(sql: string): { run(...args: unknown[]): unknown } }
    const db = (ctx.mail as unknown as { db: RawDb }).db;
    db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES (?, 'Cab2', 0, '2026-01-01T00:00:00.000Z')").run("cab-2");
    db.prepare("INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?, ?, 'CAB2-001', 'Client2', 'Affaire2', 'medium', 1, 0, '2026-01-01T00:00:00.000Z')").run("00000000-aaaa-aaaa-aaaa-000000000099", "cab-2");
    const acc2 = ctx.mail.createAccount({ cabinet_id: "cab-2", provider: "imap", email: "cab2@x.fr", display_name: "Cab2", auth_blob: "{}" });
    const fol2 = ctx.mail.upsertFolder({ account_id: acc2.id, remote_id: "INBOX", name: "Inbox", role: "inbox", unread_count: 0 });
    const thread2 = ctx.mail.upsertThread({ account_id: acc2.id, folder_id: fol2.id, remote_id: "T99", subject: "Confidentiel cab-2", snippet: null, last_message_at: "2026-05-30T09:00:00.000Z", unread: false, has_attachments: false });

    // L'identité cab-1 tente de lire un threadId réel appartenant à cab-2 → null
    expect(await deps.readEmailThread!({ threadId: thread2.id })).toBeNull();
  });

  it("readEmailThread — body_text de 5000 chars → tronqué à 4000", async () => {
    const { ctx, deps } = makeMailDeps();
    const { thread, account } = seedThread(ctx);

    // Ajouter un message avec un corps long
    ctx.mail.upsertMessage({
      thread_id: thread.id, account_id: account.id, remote_id: "M2",
      from_name: "Me Long", from_addr: "long@x.fr", to_addrs: ["cabinet@x.fr"], cc_addrs: [],
      date: "2026-05-30T11:00:00.000Z", body_html: null, body_text: "A".repeat(5000), seen: false,
    });

    const detail = await deps.readEmailThread!({ threadId: thread.id });
    const longMsg = detail!.messages.find((m) => m.from.includes("long@x.fr"));
    expect(longMsg!.text.length).toBe(4000);
  });

  it("sendEmail sans accountId → premier compte connecté, envoi via handleSendMail", async () => {
    const { ctx, deps } = makeMailDeps();
    seedThread(ctx);

    const out = await deps.sendEmail!({ to: ["client@y.fr"], subject: "Suivi", text: "Bonjour," });
    expect(out).toEqual({ ok: true });
  });

  it("sendEmail sans aucun compte → erreur explicite, pas d'envoi", async () => {
    const { deps } = makeMailDeps();
    await expect(
      deps.sendEmail!({ to: ["client@y.fr"], subject: "Suivi", text: "Bonjour," }),
    ).rejects.toThrow(/Aucun compte email/);
  });
});

describe("liveAgentToolDeps.createDocument — honnêteté du documentId", () => {
  function makeDeps(imported: CaseDocumentSummary[]) {
    const ctx = makePraxiaCtx();
    const importFn = vi.fn(() => Promise.resolve({ data: imported }));
    const deps = liveAgentToolDeps({
      ctx,
      identity: IDENTITY,
      bearer: "valid-token",
      documentOptions: { dataDir: tmpdir(), documents: { import: importFn } },
    });
    return { deps, importFn };
  }

  it("ingestion silencieusement vide (data: []) → throw, JAMAIS d'id fabriqué", async () => {
    const { deps } = makeDeps([]);
    await expect(
      deps.createDocument({ dossierId: SAMPLE_CASE.id, title: "Note de synthèse", body: "# Note" }),
    ).rejects.toThrow(/n'a pas pu être/);
  });

  it("ingestion réussie → renvoie l'id RÉEL du document créé", async () => {
    const { deps } = makeDeps([docSummary("doc-77", "Note de synthèse.md")]);
    const out = await deps.createDocument({
      dossierId: SAMPLE_CASE.id,
      title: "Note de synthèse",
      body: "# Note",
    });
    expect(out.id).toBe("doc-77");
    expect(out.dossierId).toBe(SAMPLE_CASE.id);
  });
});

describe("liveAgentToolDeps.readCasePiece — lecture réelle d'une pièce", () => {
  let dataDir: string;
  const ctx = makePraxiaCtx();
  const deps = () =>
    liveAgentToolDeps({
      ctx,
      identity: IDENTITY,
      bearer: "valid-token",
      documentOptions: { dataDir, documents: { import: vi.fn(() => Promise.resolve({ data: [] })) } },
    });

  beforeAll(async () => {
    process.env.PRAXIA_DB_KEY = "07".repeat(32);
    dataDir = await mkdtemp(join(tmpdir(), "praxia-read-piece-"));
    const src = await mkdtemp(join(tmpdir(), "praxia-read-piece-src-"));
    const files: Record<string, string> = {
      "lettre-licenciement.txt": "Licenciement de M. Durand pour les faits suivants : 1. Le 8 septembre 2026 …",
      "convocation-prudhommes.txt": "Convocation devant le conseil de prud'hommes le 3 décembre 2026.",
      "gros.txt": "mot ".repeat(5000), // 20 000 caractères
      "scan.txt": "contenu à vider",
      "enorme.txt": "mot ".repeat(60_000), // 240 000 caractères > plafond de lecture 200 000
    };
    for (const [name, text] of Object.entries(files)) await writeFile(join(src, name), text, "utf8");
    await importCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: Object.keys(files).map((n) => join(src, n)),
      dataDir,
      cases: ctx.cases,
    });
    // « scan.txt » : aucune extraction de texte (pièce scannée).
    // Le sidecar est supprimé aussi, sinon la réparation des chemins le recâble.
    const manifest = await readCaseDocumentManifest(dataDir, SAMPLE_CASE.id);
    const scan = manifest.documents.find((d) => d.originalName === "scan.txt");
    if (scan?.normalizedPath) await rm(scan.normalizedPath, { force: true });
    await writeCaseDocumentManifest(dataDir, SAMPLE_CASE.id, {
      documents: manifest.documents.map((d) => (d.originalName === "scan.txt" ? { ...d, normalizedPath: null } : d)),
    });
  });
  afterAll(async () => {
    await rm(dataDir, { recursive: true, force: true });
  });

  it("nom de fichier (casse ignorée) → texte déchiffré, documentId, citation", async () => {
    const out = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: "Lettre-Licenciement.TXT" });
    expect(out).toMatchObject({
      found: true,
      sourceLabel: "lettre-licenciement.txt",
      part: 1,
      partCount: 1,
      citation: "[Pièce: lettre-licenciement.txt]",
    });
    if (!out.found) throw new Error("attendu : trouvée");
    expect(out.text).toContain("pour les faits suivants");
    expect(out.documentId).toMatch(/^[0-9a-f]{64}$/);
  });

  it("id exact et sous-chaîne unique résolvent la même pièce", async () => {
    const byName = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: "lettre-licenciement.txt" });
    if (!byName.found) throw new Error("attendu : trouvée");
    const byId = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: byName.documentId });
    const bySub = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: "licenciement" });
    expect(byId).toEqual(byName);
    expect(bySub).toEqual(byName);
  });

  it("pièce volumineuse : parties de 6000 caractères", async () => {
    const out = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: "gros.txt", part: 2 });
    expect(out).toMatchObject({ found: true, part: 2, partCount: 4 });
    if (!out.found) throw new Error("attendu : trouvée");
    expect(out.text.length).toBeLessThanOrEqual(6000);
    expect(out.text.length).toBeGreaterThan(0);
  });

  it("partie hors bornes → dernière partie existante", async () => {
    const out = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: "gros.txt", part: 99 });
    expect(out).toMatchObject({ found: true, part: 4, partCount: 4 });
  });

  it("pièce au-delà de 200 000 caractères : truncated true, parties limitées au plafond", async () => {
    const out = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: "enorme.txt", part: 99 });
    expect(out).toMatchObject({ found: true, truncated: true, part: 34, partCount: 34 });
    const small = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: "gros.txt" });
    expect(small).toMatchObject({ truncated: false });
  });

  it("pièce sans texte : found true, text vide, 1 partie", async () => {
    const out = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: "scan.txt" });
    expect(out).toMatchObject({ found: true, text: "", part: 1, partCount: 1 });
  });

  it("pièce inconnue : message + liste des pièces disponibles", async () => {
    const out = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: "contrat.pdf" });
    expect(out).toEqual({
      found: false,
      message: "Aucune pièce ne correspond à cette référence.",
      available: ["convocation-prudhommes.txt", "enorme.txt", "gros.txt", "lettre-licenciement.txt", "scan.txt"],
    });
  });

  it("sous-chaîne ambiguë → non résolue (liste des pièces)", async () => {
    const out = await deps().readCasePiece({ caseId: SAMPLE_CASE.id, piece: ".txt" });
    expect(out.found).toBe(false);
  });

  it("affaire d'un autre cabinet → rien n'est lu", async () => {
    const out = await deps().readCasePiece({ caseId: "00000000-ffff-ffff-ffff-000000000099", piece: "gros.txt" });
    expect(out).toMatchObject({ found: false, available: [] });
  });
});

describe("liveAgentToolDeps — repli bibliothèque juridique serveur", () => {
  const documentOptions = { dataDir: tmpdir(), documents: { import: vi.fn(() => Promise.resolve({ data: [] })) } };

  it("pack local absent + recherche distante → searchLegalLibrary passe par le serveur", () => {
    const remote = vi.fn().mockResolvedValue([{ citation: "Code du travail, art. L1234-1", title: "t", snippet: "s" }]);
    const deps = liveAgentToolDeps({ ctx: makePraxiaCtx(), identity: IDENTITY, bearer: "valid-token", documentOptions, remoteLegalSearch: remote });
    expect(deps.searchLegalLibrary).toBe(remote);
  });

  it("pack local présent → le local gagne, le serveur n'est jamais appelé", async () => {
    const ctx = makePraxiaCtx();
    const localSearch = vi.fn().mockResolvedValue([{ citation: "C. trav., art. L1", title: "t", text: "x", url: "https://www.legifrance.gouv.fr/a" }]);
    ctx.legalKnowledge = { search: localSearch };
    const remote = vi.fn();
    const deps = liveAgentToolDeps({ ctx, identity: IDENTITY, bearer: "valid-token", documentOptions, jurisdictionId: "FR", remoteLegalSearch: remote });
    const hits = await deps.searchLegalLibrary!({ query: "faute grave" });
    expect(localSearch).toHaveBeenCalled();
    expect(remote).not.toHaveBeenCalled();
    expect(hits[0]).toEqual({ citation: "C. trav., art. L1", title: "t", snippet: "x", url: "https://www.legifrance.gouv.fr/a" });
  });

  it("ni pack ni serveur → outil absent", () => {
    const deps = liveAgentToolDeps({ ctx: makePraxiaCtx(), identity: IDENTITY, bearer: "valid-token", documentOptions });
    expect(deps.searchLegalLibrary).toBeUndefined();
  });
});
