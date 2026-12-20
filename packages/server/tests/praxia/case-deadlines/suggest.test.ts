import { describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";

import { handleSuggestDeadlines, type SuggestDeadlinesOptions } from "../../../src/api/v1/praxia/case-deadlines/handlers.js";
import { parseDeadlineLines, verifySuggestion } from "../../../src/api/v1/praxia/case-deadlines/suggest.js";
import { SqlCipherDeadlineStore } from "../../../src/persistence/case-deadline-store.js";
import { SCHEMA_SQL } from "../../../src/persistence/schema.js";
import { makePraxiaCtx, SAMPLE_CASE } from "../_fixtures.js";

const LINE =
  "2027-01-19 | audience | Audience de jugement | convocation.pdf | se tiendra le 19 janvier 2027 à 14h";

const CONVOCATION = {
  documentId: "doc-conv",
  label: "convocation.pdf",
  snippet: "Le tribunal vous informe que l'affaire se tiendra le 19 janvier 2027 à 14h en salle 3.",
};

describe("parseDeadlineLines", () => {
  it("lit une ligne valide", () => {
    expect(parseDeadlineLines(LINE)).toEqual([
      {
        date: "2027-01-19",
        kind: "audience",
        label: "Audience de jugement",
        document: "convocation.pdf",
        excerpt: "se tiendra le 19 janvier 2027 à 14h",
      },
    ]);
  });

  it("ignore les lignes invalides (type inconnu, date mal formée, champ manquant, prose)", () => {
    const text = [
      "Voici les échéances trouvées :",
      "2027-01-19 | vacances | Libellé | a.pdf | extrait 2027-01-19",
      "19/01/2027 | audience | Libellé | a.pdf | extrait",
      "2027-01-19 | audience | Libellé | a.pdf",
      "2027-01-19 | audience |  | a.pdf | extrait",
      LINE,
    ].join("\n");
    expect(parseDeadlineLines(text)).toHaveLength(1);
  });

  it("libellé réduit à une ligne de 120 caractères au plus ; extrait de plus de 500 caractères ignoré", () => {
    const [a] = parseDeadlineLines(`2027-01-19 | audience | ${"x".repeat(300)} | a.pdf | texte avec date 2027-01-19`);
    expect(a?.label).toHaveLength(120);
    const long = "mot ".repeat(130) + "2027-01-19";
    expect(parseDeadlineLines(`2027-01-19 | audience | L | a.pdf | ${long}`)).toHaveLength(0);
  });

  it("garde un « | » à l'intérieur de l'extrait", () => {
    const [s] = parseDeadlineLines("2027-01-19 | echeance | Dépôt | a.pdf | avant le 19/01/2027 | sous peine de rejet");
    expect(s?.excerpt).toBe("avant le 19/01/2027 | sous peine de rejet");
  });
});

describe("verifySuggestion (échéance inventée écartée)", () => {
  const base = {
    date: "2027-01-19",
    kind: "audience" as const,
    label: "Audience",
    document: "convocation.pdf",
    excerpt: "se tiendra le 19 janvier 2027 à 14h",
  };

  it("extrait présent dans la pièce nommée, avec la date → retenue", () => {
    expect(verifySuggestion(base, [CONVOCATION])).toEqual({ documentId: "doc-conv" });
  });

  it("tolère casse, espaces et accents", () => {
    expect(
      verifySuggestion({ ...base, excerpt: "SE  TIENDRA le 19 JANVIER 2027   a 14h" }, [CONVOCATION]),
    ).toEqual({ documentId: "doc-conv" });
  });

  it("extrait absent de la pièce → écartée", () => {
    expect(verifySuggestion({ ...base, excerpt: "sera plaidée le 19 janvier 2027" }, [CONVOCATION])).toBeNull();
  });

  it("extrait présent mais sans la date → écartée", () => {
    expect(
      verifySuggestion({ ...base, date: "2027-02-20", excerpt: "se tiendra le 19 janvier 2027 à 14h" }, [CONVOCATION]),
    ).toBeNull();
  });

  it("date inexistante (2027-02-30) → écartée", () => {
    const source = { ...CONVOCATION, snippet: "rendez-vous le 30/02/2027 au greffe" };
    expect(verifySuggestion({ ...base, date: "2027-02-30", excerpt: "rendez-vous le 30/02/2027 au greffe" }, [source])).toBeNull();
  });

  it("extrait sans mot de 4 lettres hors date → écarté ; avec un tel mot → retenu", () => {
    const source = [
      {
        documentId: "d",
        label: "p.pdf",
        snippet: "Fait à Lyon le 19/01/2027 par le greffe. L'audience du 19 janvier 2027 est fixée ; audience le 19/01/2027 à 14h.",
      },
    ];
    const at = (excerpt: string) => verifySuggestion({ ...base, document: "p.pdf", excerpt }, source);
    expect(at("19/01/2027")).toBeNull();
    expect(at("le 19/01/2027")).toBeNull();
    expect(at("le 19 janvier 2027 à 14h")).toBeNull();
    expect(at("audience du 19 janvier 2027")).toEqual({ documentId: "d" });
    expect(at("audience le 19/01/2027 à 14h")).toEqual({ documentId: "d" });
    expect(at("à Lyon le 19/01/2027")).toEqual({ documentId: "d" });
  });

  it("pièce nommée inexistante, ou nom d'une autre pièce → écartée", () => {
    expect(verifySuggestion({ ...base, document: "autre.pdf" }, [CONVOCATION])).toBeNull();
    const other = { documentId: "doc-b", label: "autre.pdf", snippet: "rien" };
    expect(verifySuggestion(base, [other])).toBeNull();
  });

  it("source sans documentId (liste des pièces non lues) → jamais retenue", () => {
    const unread = { label: "convocation.pdf", snippet: CONVOCATION.snippet };
    expect(verifySuggestion(base, [unread])).toBeNull();
  });

  it("les trois formats de date sont reconnus", () => {
    const source = (snippet: string) => [{ documentId: "d", label: "p.pdf", snippet }];
    const s = (excerpt: string) => ({ ...base, document: "p.pdf", excerpt });
    expect(verifySuggestion(s("audience fixée le 19/01/2027"), source("Fait: audience fixée le 19/01/2027 à Lyon"))).not.toBeNull();
    expect(verifySuggestion(s("audience fixée le 19 janvier 2027"), source("Fait: audience fixée le 19 janvier 2027 à Lyon"))).not.toBeNull();
    expect(verifySuggestion(s("audience fixée le 2027-01-19"), source("Fait: audience fixée le 2027-01-19 à Lyon"))).not.toBeNull();
  });

  it("« 1er janvier 2027 » compte pour le 1er du mois ; mois accentués reconnus", () => {
    const at = (date: string, excerpt: string) =>
      verifySuggestion({ ...base, date, document: "p.pdf", excerpt }, [
        { documentId: "d", label: "p.pdf", snippet: `Pièce : ${excerpt} (fin)` },
      ]);
    expect(at("2027-01-01", "dépôt au plus tard avant le 1er janvier 2027")).not.toBeNull();
    expect(at("2027-02-17", "dépôt au plus tard le 17 février 2027")).not.toBeNull();
    expect(at("2027-08-05", "dépôt au plus tard le 5 août 2027")).not.toBeNull();
    expect(at("2027-12-24", "dépôt au plus tard le 24 décembre 2027")).not.toBeNull();
    // Un autre jour que le 1er n'accepte pas « er ».
    expect(at("2027-01-11", "dépôt au plus tard avant le 1er janvier 2027")).toBeNull();
    // Pas de faux positif sur un nombre plus long (119/01/2027).
    expect(at("2027-01-19", "dépôt au plus tard le 119/01/2027")).toBeNull();
  });
});

const OTHER_CASE = "00000000-dddd-dddd-dddd-000000000009";

function setup(content: string | Error | null = null) {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','T',0,'2026-01-01')").run();
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-2','U',0,'2026-01-01')").run();
  const addCase = (id: string, cab: string, ref: string) =>
    db.prepare(
      "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?,?,?,'C','M','medium',1,0,'2026-01-01')",
    ).run(id, cab, ref);
  addCase(SAMPLE_CASE.id, "cab-1", SAMPLE_CASE.reference);
  addCase(OTHER_CASE, "cab-2", "AFF-AUTRE");
  const ctx = makePraxiaCtx();
  const store = new SqlCipherDeadlineStore(db);
  (ctx as { deadlines: unknown }).deadlines = store;
  const find = db.prepare("SELECT id, reference FROM case_file WHERE id = ? AND cabinet_id = ?");
  ctx.cases.get = vi.fn((args: { id: string; cabinet_id: string }) =>
    Promise.resolve(find.get(args.id, args.cabinet_id) ?? null),
  ) as typeof ctx.cases.get;
  const chat = vi.fn((_input: unknown) =>
    content instanceof Error
      ? Promise.reject(content)
      : Promise.resolve({ message: { role: "assistant", content: content ?? "" }, done: true }),
  );
  Object.assign(ctx, { chatLlm: { chat } });
  return { ctx, store, chat };
}

const SOURCES = [
  CONVOCATION,
  {
    documentId: "doc-mise",
    label: "mise-en-demeure.pdf",
    snippet: "Vous disposez jusqu'au 05/03/2027 pour régulariser, à défaut nous saisirons le tribunal.",
  },
  { label: "Pièces non lues", snippet: "faute de place : annexe.pdf" },
];
const loadSources = () => Promise.resolve(SOURCES);
const opts = { dataDir: "/inutile", loadSources, now: () => new Date(2026, 10, 14, 23, 30) };

const L_AUDIENCE = LINE;
const L_MISE = "2027-03-05 | echeance | Régularisation | mise-en-demeure.pdf | jusqu'au 05/03/2027 pour régulariser";
const L_INVENTEE = "2027-04-01 | echeance | Date inventée | mise-en-demeure.pdf | le 1er avril 2027 sera le dernier délai";

async function suggest(ctx: ReturnType<typeof makePraxiaCtx>, caseId = SAMPLE_CASE.id, o: SuggestDeadlinesOptions = opts) {
  return handleSuggestDeadlines(caseId, "valid-token", ctx, o);
}

describe("POST /v1/cases/:id/deadlines/suggest", () => {
  it("2 lignes valides + 1 inventée → 2 suggestions, extraits vérifiés, rien enregistré", async () => {
    const { ctx, store } = setup([L_AUDIENCE, L_MISE, L_INVENTEE].join("\n"));
    const r = await suggest(ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual([
      {
        date: "2027-01-19",
        kind: "audience",
        label: "Audience de jugement",
        documentId: "doc-conv",
        documentName: "convocation.pdf",
        excerpt: "se tiendra le 19 janvier 2027 à 14h",
      },
      {
        date: "2027-03-05",
        kind: "echeance",
        label: "Régularisation",
        documentId: "doc-mise",
        documentName: "mise-en-demeure.pdf",
        excerpt: "jusqu'au 05/03/2027 pour régulariser",
      },
    ]);
    expect(store.list({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id })).toHaveLength(0);
  });

  it("fenêtre relue chez le fournisseur AVANT le budget des pièces", async () => {
    const { ctx, chat } = setup(L_AUDIENCE);
    let window = 8_192;
    const prepareContextWindow = () => {
      window = 1_048_576;
      return Promise.resolve();
    };
    Object.assign(ctx, { chatLlm: { chat, prepareContextWindow, contextWindow: () => window } });
    const load = vi.fn((_args: { budgetTokens: number }) => Promise.resolve(SOURCES));
    await suggest(ctx, SAMPLE_CASE.id, { ...opts, loadSources: load });
    expect(load.mock.calls[0]![0].budgetTokens).toBeGreaterThan(900_000);
  });

  it("le texte du modèle n'est jamais renvoyé tel quel", async () => {
    const { ctx } = setup(`Bien sûr ! Voici.\n${L_AUDIENCE}\nBonne journée.`);
    const r = await suggest(ctx);
    expect(JSON.stringify(r)).not.toContain("Bien sûr");
  });

  it("écarte les dates déjà présentes à l'identique (même date ET même type, même faite)", async () => {
    const { ctx, store } = setup([L_AUDIENCE, L_MISE].join("\n"));
    const done = store.create({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id, label: "Audience", due_date: "2027-01-19", kind: "audience" });
    store.update({ id: done.id, cabinet_id: "cab-1", case_id: SAMPLE_CASE.id, done: true });
    // Même date mais autre type : conservée.
    store.create({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id, label: "Autre", due_date: "2027-03-05", kind: "rdv" });
    const r = await suggest(ctx);
    if (!r.ok) throw new Error("attendu ok");
    expect(r.body.data.map((s) => s.date)).toEqual(["2027-03-05"]);
  });

  it("dédoublonne deux suggestions de même date et même pièce", async () => {
    const { ctx } = setup([L_AUDIENCE, L_AUDIENCE.replace("Audience de jugement", "Autre libellé")].join("\n"));
    const r = await suggest(ctx);
    if (!r.ok) throw new Error("attendu ok");
    expect(r.body.data).toHaveLength(1);
  });

  it("même date et même type trouvés dans deux pièces → une seule suggestion (la première)", async () => {
    const conclusions = {
      documentId: "doc-concl",
      label: "conclusions-adverses.pdf",
      snippet: "Les parties sont convoquées à l'audience du 19 janvier 2027 devant le tribunal.",
    };
    const L_CONCL = "2027-01-19 | audience | Audience | conclusions-adverses.pdf | à l'audience du 19 janvier 2027";
    const { ctx } = setup([L_AUDIENCE, L_CONCL].join("\n"));
    const r = await suggest(ctx, SAMPLE_CASE.id, { ...opts, loadSources: () => Promise.resolve([...SOURCES, conclusions]) });
    if (!r.ok) throw new Error("attendu ok");
    expect(r.body.data.map((s) => [s.date, s.kind, s.documentId])).toEqual([["2027-01-19", "audience", "doc-conv"]]);
  });

  it("affaire sans pièce indexée → { data: [] }, sans appeler le modèle", async () => {
    const { ctx, chat } = setup(L_AUDIENCE);
    const r = await suggest(ctx, SAMPLE_CASE.id, { dataDir: "/x", loadSources: () => Promise.resolve([SOURCES[2]!]) });
    expect(r).toMatchObject({ ok: true, body: { data: [] } });
    expect(chat).not.toHaveBeenCalled();
  });

  it("ne renvoie que les dates à partir d'aujourd'hui (jour local), jamais une date passée", async () => {
    const { ctx } = setup([L_AUDIENCE, L_MISE].join("\n"));
    const at = (now: Date) => suggest(ctx, SAMPLE_CASE.id, { ...opts, now: () => now });
    const dates = async (now: Date) => {
      const r = await at(now);
      if (!r.ok) throw new Error("attendu ok");
      return r.body.data.map((x) => x.date);
    };
    expect(await dates(new Date(2027, 0, 19, 23, 59))).toEqual(["2027-01-19", "2027-03-05"]);
    expect(await dates(new Date(2027, 0, 20, 0, 1))).toEqual(["2027-03-05"]);
    expect(await dates(new Date(2027, 2, 6, 9, 0))).toEqual([]);
  });

  it("le prompt interdit de calculer un délai et fixe le format de ligne ; les pièces sont envoyées", async () => {
    const { ctx, chat } = setup("");
    await suggest(ctx);
    const messages = (chat.mock.calls[0]![0] as { messages: Array<{ role: string; content: string }> }).messages;
    const system = messages.find((m) => m.role === "system")!.content;
    expect(system).toContain("ne calcule jamais un délai");
    expect(system).toContain("DATE | TYPE | LIBELLÉ | NOM DE LA PIÈCE | EXTRAIT EXACT");
    expect(messages.map((m) => m.content).join("\n")).toContain("convocation.pdf");
  });

  it("aucun moteur d'IA → 503 en français", async () => {
    const { ctx } = setup("");
    Object.assign(ctx, { chatLlm: null, llm: null });
    const r = await suggest(ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(503);
      expect(r.body.error.message).toMatch(/indisponible/);
    }
  });

  it("échec du modèle → 503 sans détail technique", async () => {
    const { ctx } = setup(new Error("ECONNREFUSED 127.0.0.1:11434"));
    const r = await suggest(ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(503);
      expect(r.body.error.message).not.toMatch(/ECONNREFUSED/);
    }
  });

  it("affaire d'un autre cabinet ou inconnue → 404 ; id invalide → 400", async () => {
    const { ctx, chat } = setup(L_AUDIENCE);
    for (const id of [OTHER_CASE, "00000000-dddd-dddd-dddd-0000000000aa"]) {
      const r = await suggest(ctx, id);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.status).toBe(404);
    }
    const bad = await suggest(ctx, "../etc");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.status).toBe(400);
    expect(chat).not.toHaveBeenCalled();
  });

  it("échec du modèle : audit en erreur", async () => {
    const { ctx } = setup(new Error("boom"));
    await suggest(ctx);
    const calls = (ctx.audit.log as ReturnType<typeof vi.fn>).mock.calls as Array<[{ status: string }]>;
    expect(calls).toHaveLength(1);
    expect(calls[0]![0].status).toBe("error");
  });

  it("audit : l'action est journalisée sans contenu de pièce ni extrait", async () => {
    const { ctx } = setup(L_AUDIENCE);
    await suggest(ctx);
    const calls = (ctx.audit.log as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls).toHaveLength(1);
    const entry = JSON.stringify(calls[0]);
    expect(entry).toContain(SAMPLE_CASE.id);
    expect(entry).not.toContain("janvier");
    expect(entry).not.toContain("convocation");
  });

  describe("create avec provenance", () => {
    const body = { label: "Audience", due_date: "2027-01-19", kind: "audience" as const };
    const known = { dataDir: "/x", documentExists: (caseId: string, docId: string) => Promise.resolve(caseId === SAMPLE_CASE.id && docId === "doc-conv") };
    const create = async (ctx: ReturnType<typeof makePraxiaCtx>, b: unknown) => {
      const { handleCreateDeadline } = await import("../../../src/api/v1/praxia/case-deadlines/handlers.js");
      return handleCreateDeadline(SAMPLE_CASE.id, b, "valid-token", ctx, known);
    };

    it("pièce de l'affaire + extrait → enregistrés", async () => {
      const { ctx, store } = setup("");
      const r = await create(ctx, { ...body, source_document_id: "doc-conv", source_excerpt: "se tiendra le 19 janvier 2027" });
      expect(r.ok).toBe(true);
      expect(store.list({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id })[0]).toMatchObject({
        source_document_id: "doc-conv",
        source_excerpt: "se tiendra le 19 janvier 2027",
      });
    });

    it("pièce d'une autre affaire (absente du manifeste) → 400, rien enregistré", async () => {
      const { ctx, store } = setup("");
      const r = await create(ctx, { ...body, source_document_id: "doc-autre-affaire", source_excerpt: "extrait" });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.status).toBe(400);
        expect(r.body.error.message).toBe("Pièce introuvable dans cette affaire.");
      }
      expect(store.list({ cabinet_id: "cab-1", case_id: SAMPLE_CASE.id })).toHaveLength(0);
    });

    it("un seul des deux champs → 400", async () => {
      const { ctx } = setup("");
      for (const partial of [{ source_document_id: "doc-conv" }, { source_excerpt: "extrait" }]) {
        const r = await create(ctx, { ...body, ...partial });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.status).toBe(400);
      }
    });

    it("id de pièce non sûr ou extrait de plus de 500 caractères → 400", async () => {
      const { ctx } = setup("");
      for (const bad of [
        { source_document_id: "../../etc", source_excerpt: "extrait" },
        { source_document_id: "doc-conv", source_excerpt: "x".repeat(501) },
      ]) {
        const r = await create(ctx, { ...body, ...bad });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.status).toBe(400);
      }
    });
  });
});
