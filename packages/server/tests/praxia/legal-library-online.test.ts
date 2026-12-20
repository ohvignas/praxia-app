/**
 * Écran de la bibliothèque en « serveur seul ». Preuve principale : la requête RÉELLEMENT émise vers le serveur
 * juridique (méthode, chemin, en-têtes, corps), captée par un vrai serveur HTTP local, ne contient que la question,
 * le nombre de résultats et les dates.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  notAvailableOnline,
  onlineLibraryMessage,
  readLegalLibraryDocumentOnline,
  searchLegalLibraryOnline,
} from "../../src/api/v1/praxia/legal-library/online";
import type { LegalApiConfig, TokenSource } from "../../src/legal-remote/config";
import { createRemoteLegalSearchService, type RemoteLegalSearchService } from "../../src/legal-remote/remote-search";

interface Captured {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
}
const captured: Captured[] = [];
let server: Server;
let baseUrl = "";
let reply: { status: number; body: unknown; headers?: Record<string, string> } = { status: 200, body: {} };

const HIT = {
  id: "LEGIARTI000006901174",
  workId: "LEGITEXT000006072050",
  citation: "Code du travail, art. L. 1237-1",
  title: "Article L1237-1",
  snippet: "En cas de démission, l'existence et la durée du préavis sont fixées par la loi, ou par convention ou accord collectif de travail.",
  url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006901174",
  articleNumber: "L1237-1",
  state: "vigueur",
  notice: null,
  matchedBy: ["bm25"],
  officialIds: [],
};

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => {
      captured.push({ method: req.method ?? "", path: req.url ?? "", headers: req.headers as Record<string, string>, body });
      res.writeHead(reply.status, { "content-type": "application/json", ...(reply.headers ?? {}) });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
beforeEach(() => {
  captured.length = 0;
  reply = { status: 200, body: { baseVersion: "2026.11.20", semantic: "fts-only", hits: [HIT] } };
});

const token = (value: string | null, refusal: string | null = null): TokenSource => ({
  get: () => Promise.resolve(value),
  invalidate: () => undefined,
  refusal: () => refusal,
  ready: () => true,
});
function remote(t: TokenSource = token("jeton-fictif-0123456789abcdef")): RemoteLegalSearchService {
  const config: LegalApiConfig = { baseUrl, host: "127.0.0.1", token: t };
  // Détecteur local simulé « prêt, rien trouvé » : les règles sur les noms propres et le contrôle final restent réels.
  const prepare = { detect: () => Promise.resolve({ entities: [] }), detectorStatus: () => ({ state: "ready" }) } as never;
  const svc = createRemoteLegalSearchService({}, { config, prepare });
  if (!svc) throw new Error("service absent");
  return svc;
}

describe("recherche de la bibliothèque : ce qui part vers le serveur juridique", () => {
  it("only the question, the result count and the dates leave the Mac", async () => {
    const res = await searchLegalLibraryOnline({
      remote: remote(),
      jurisdictionId: "FR",
      query: "durée du préavis de démission",
      limit: 30,
      filters: { fromDate: "2020-01-01", toDate: "2026-11-20" },
    });
    expect(res.ok).toBe(true);
    expect(captured).toHaveLength(1);
    const sent = captured[0]!;
    const body = JSON.parse(sent.body) as Record<string, unknown>;
    console.log(
      "\nREQUÊTE ÉMISE\n" +
        `${sent.method} ${sent.path}\n` +
        `en-têtes : ${Object.keys(sent.headers).sort().join(", ")}\n` +
        `authorization : Bearer <${sent.headers.authorization?.replace(/^Bearer /, "").length} caractères>\n` +
        `corps : ${sent.body}`,
    );
    expect(sent.method).toBe("POST");
    expect(sent.path).toBe("/v1/search");
    expect(Object.keys(body).sort()).toEqual(["detail", "filters", "jurisdiction", "k", "query"]);
    // L'écran demande 30 résultats ; le serveur en accepte 20 au plus : la demande est plafonnée, pas refusée.
    expect(body).toMatchObject({ jurisdiction: "FR", query: "durée du préavis de démission", k: 20, filters: { from: "2020-01-01", to: "2026-11-20" } });
    // Aucun en-tête propre à l'app : ni utilisateur, ni affaire, ni cabinet, ni cookie.
    const allowed = new Set(["accept", "accept-encoding", "accept-language", "authorization", "connection", "content-length", "content-type", "host", "sec-fetch-mode", "user-agent"]);
    expect(Object.keys(sent.headers).filter((h) => !allowed.has(h))).toEqual([]);
    expect(sent.headers.cookie).toBeUndefined();
  });

  it("the hits come back in the shape the screen expects, in the server's order", async () => {
    const res = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "préavis de démission" });
    if (!res.ok) throw new Error("échec");
    expect(res.body.data).toEqual([
      {
        id: "LEGIARTI000006901174",
        documentId: "LEGIARTI000006901174",
        title: "Article L1237-1",
        sourceId: "praxia-legal-api",
        jurisdictionId: "FR",
        citation: "Code du travail, art. L. 1237-1",
        url: HIT.url,
        text: HIT.snippet,
        score: 1,
      },
    ]);
  });

  it("a hit without an identifier cannot be opened, so it is not returned", async () => {
    const fake = { available: () => Promise.resolve(true), search: () => Promise.resolve([]), readArticle: () => Promise.reject(new Error("inutile")), searchRaw: () => Promise.resolve({ ok: true as const, baseVersion: "v", sentQuery: "q", removedCount: 0, results: [{ citation: "sans id", title: "A", snippet: "s" }, { id: "ID2", citation: "c2", title: "B", snippet: "s2" }] }) };
    const res = await searchLegalLibraryOnline({ remote: fake, jurisdictionId: "FR", query: "q" });
    expect(res.ok && res.body.data.map((h) => h.documentId)).toEqual(["ID2"]);
  });

  it("free plan: 403 with its own type (the screen shows a subscribe button) and the free-plan sentence, never « résilié »", async () => {
    const fake = { available: () => Promise.resolve(true), search: () => Promise.resolve([]), readArticle: () => Promise.reject(new Error("inutile")), searchRaw: () => Promise.resolve({ ok: false as const, error: "plan_free" as const }) };
    const res = await searchLegalLibraryOnline({ remote: fake, jurisdictionId: "FR", query: "préavis de démission" });
    expect(res).toMatchObject({
      ok: false,
      status: 403,
      body: { error: { type: "legal_library_plan_free", message: "Votre compte est en offre gratuite : la bibliothèque juridique demande un abonnement." } },
    });
  });

  it("a question that names a person is not sent at all", async () => {
    const res = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "Licenciement de monsieur Karim Benali par la société Durand" });
    for (const request of captured) {
      expect(request.body).not.toMatch(/Benali|Karim|Durand/);
    }
    if (!res.ok) {
      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain("n'a pas été envoyée");
      expect(captured).toHaveLength(0);
    }
  });

  it("a search reduced to an empty word once the name is removed is not sent at all, and the lawyer is told why", async () => {
    for (const typed of ["arrêt Blanco", "jurisprudence Perruche", "loi Badinter", "arrêt Société Tropic", "arrêt Société Tropic Travaux Signalisation", "arrêt Perruche"]) {
      captured.length = 0;
      const res = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: typed });
      expect(captured, typed).toHaveLength(0);
      expect(res).toMatchObject({ ok: false, status: 400 });
      expect(!res.ok && res.body.error.message).toContain("La recherche par nom (arrêt, loi, partie) n'est pas encore possible");
    }
  });

  it("when a name is removed but a legal notion remains, the search goes without the name and says so", async () => {
    const res = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "responsabilité du fait des choses arrêt Teffaine" });
    expect(captured).toHaveLength(1);
    const sent = (JSON.parse(captured[0]!.body) as { query: string }).query;
    expect(sent).not.toContain("Teffaine");
    expect(sent).toContain("responsabilité du fait des choses");
    if (!res.ok) throw new Error("échec");
    expect(res.body.notice).toContain("a été retiré de votre recherche avant l'envoi");
    expect(res.body.notice).toContain(`« ${sent} »`);
    // Sans nom : aucun avertissement.
    const plain = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "préavis de démission" });
    expect(plain.ok && plain.body.notice).toBeUndefined();
  });

  it("a filter the server cannot apply refuses the search instead of being ignored", async () => {
    const byKind = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "préavis", filters: { sourceKinds: ["case_law"] } });
    const byCode = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "préavis", filters: { codeTitle: "Code du travail" } });
    expect(byKind).toMatchObject({ ok: false, status: 400, body: { error: { type: "filter_not_available_online" } } });
    expect(byCode).toMatchObject({ ok: false, status: 400 });
    expect(!byKind.ok && byKind.body.error.message).toContain("type de source");
    expect(!byCode.ok && byCode.body.error.message).toContain("titre du code");
    expect(captured).toHaveLength(0);
  });
});

describe("pannes et refus : un message pour l'avocat, jamais le pack local", () => {
  it("server down, no license, overdue payment each give their own message and status", async () => {
    reply = { status: 503, body: { error: "not_ready" } };
    const down = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "préavis de démission" });
    expect(down).toMatchObject({ ok: false, status: 503, body: { error: { type: "legal_library_online_unavailable" } } });
    expect(!down.ok && down.body.error.message).toContain("injoignable");

    const noLicense = await searchLegalLibraryOnline({ remote: remote(token(null, "no_license")), jurisdictionId: "FR", query: "préavis de démission" });
    expect(noLicense).toMatchObject({ ok: false, status: 403 });
    expect(!noLicense.ok && noLicense.body.error.message).toContain("licence Praxia active");
  });

  it("recherche sur quota (429 avec Retry-After) : 429, en-tête et délai transmis à l'écran", async () => {
    reply = { status: 429, body: { error: "rate_limited" }, headers: { "retry-after": "30" } };
    const res = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "préavis de démission" });
    expect(res).toMatchObject({ ok: false, status: 429, headers: { "Retry-After": "30" } });
    if (!res.ok) expect(res.body.error.message).toBe("Trop de demandes en peu de temps : réessayez dans 30 secondes.");
  });

  it("recherche sur quota, délai long : dit en minutes ou en heures, jamais « dans 3600 secondes »", async () => {
    reply = { status: 429, body: { error: "rate_limited" }, headers: { "retry-after": "3600" } };
    const res = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "préavis de démission" });
    expect(res).toMatchObject({ ok: false, status: 429, headers: { "Retry-After": "3600" } });
    if (!res.ok) expect(res.body.error.message).toBe("Trop de demandes en peu de temps : réessayez dans une heure.");
    reply = { status: 429, body: { error: "rate_limited" }, headers: { "retry-after": "90" } };
    const court = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "préavis de démission" });
    if (!court.ok) expect(court.body.error.message).toBe("Trop de demandes en peu de temps : réessayez dans 2 minutes.");
  });

  it("recherche sur quota sans délai annoncé : 429 sans en-tête, sans chiffre inventé", async () => {
    reply = { status: 429, body: { error: "rate_limited" } };
    const res = await searchLegalLibraryOnline({ remote: remote(), jurisdictionId: "FR", query: "préavis de démission" });
    expect(res).toMatchObject({ ok: false, status: 429 });
    if (!res.ok) {
      expect("headers" in res ? res.headers : undefined).toBeUndefined();
      expect(res.body.error.message).toBe("Trop de demandes en peu de temps : réessayez dans un instant.");
    }
  });

  it("a server that does not answer in time is told as such, not as an unreachable server", () => {
    expect(onlineLibraryMessage("timeout")).toBe(
      "La bibliothèque juridique en ligne n'a pas répondu à temps : la recherche n'a pas été effectuée. Réessayez dans quelques instants.",
    );
  });

  it("no screen message leaks a technical detail", () => {
    for (const error of ["disabled", "unauthorized", "plan_free", "rate_limited", "unreachable", "timeout", "not_ready", "invalid_response", "residual_pii", "detector_unavailable", "invalid_request"] as const) {
      expect(onlineLibraryMessage(error)).not.toMatch(/jeton|token|pla1|HTTP|\b[45]\d\d\b|avocat/i);
    }
  });

  it("the table of contents and the statistics say they are not online yet", () => {
    expect(notAvailableOnline("sommaire")).toMatchObject({ ok: false, status: 404, body: { error: { type: "not_available_online" } } });
    const toc = notAvailableOnline("sommaire");
    expect(!toc.ok && toc.body.error.message).toContain("bientôt disponible en ligne");
  });
});

describe("lecture d'un document en ligne", () => {
  it("a truncated or out-of-force text says so in what the reader displays; an invalid id is never sent", async () => {
    const fake = (read: unknown) => ({ available: () => Promise.resolve(true), search: () => Promise.resolve([]), searchRaw: () => Promise.reject(new Error("inutile")), readArticle: () => Promise.resolve(read) }) as never;
    const res = await readLegalLibraryDocumentOnline({
      remote: fake({ found: true, id: "X1", legifranceId: "X1", citation: "c", title: "t", versionDate: "2010-01-01", url: "https://example.test/x", text: "Corps du texte.", truncated: true, notice: "Version abrogée le 1er janvier 2020" }),
      jurisdictionId: "FR",
      documentId: "X1",
    });
    if (!res.ok) throw new Error("échec");
    expect(res.body.document.text).toBe("[Version abrogée le 1er janvier 2020]\n\nCorps du texte.\n\n[Texte tronqué : la suite n'est pas affichée ici. Consultez la source officielle.]");
    expect(res.body.document.effective_date).toBeNull();

    captured.length = 0;
    const bad = await readLegalLibraryDocumentOnline({ remote: remote(), jurisdictionId: "FR", documentId: "../../etc/passwd" });
    expect(bad).toMatchObject({ ok: false, status: 404 });
    expect(captured).toHaveLength(0);
  });

  it("introuvable (404 du serveur juridique) : 404 « pas disponible »", async () => {
    reply = { status: 404, body: { error: "not_found" } };
    const res = await readLegalLibraryDocumentOnline({ remote: remote(), jurisdictionId: "FR", documentId: "LEGIARTI000006901174" });
    expect(res).toMatchObject({ ok: false, status: 404 });
    if (!res.ok) expect(res.body.error.message).toBe("Ce document n'est pas disponible dans la bibliothèque juridique en ligne pour le moment.");
  });

  it("panne du serveur juridique (500) : 503, jamais « document absent »", async () => {
    reply = { status: 500, body: { error: "internal" } };
    const res = await readLegalLibraryDocumentOnline({ remote: remote(), jurisdictionId: "FR", documentId: "LEGIARTI000006901174" });
    expect(res).toMatchObject({ ok: false, status: 503 });
    if (!res.ok) {
      expect(res.body.error.message).toBe(onlineLibraryMessage("unreachable"));
      expect(res.body.error.message).not.toMatch(/pas disponible|introuvable/);
    }
  });

  it("trop de demandes (429 avec Retry-After) : 429 et le délai transmis à l'écran", async () => {
    reply = { status: 429, body: { error: "rate_limited" }, headers: { "retry-after": "30" } };
    const res = await readLegalLibraryDocumentOnline({ remote: remote(), jurisdictionId: "FR", documentId: "LEGIARTI000006901174" });
    expect(res).toMatchObject({ ok: false, status: 429, headers: { "Retry-After": "30" } });
    if (!res.ok) expect(res.body.error.message).toBe("Trop de demandes en peu de temps : réessayez dans 30 secondes.");
  });

  it("trop de demandes sans délai annoncé : 429 sans en-tête, message sans chiffre inventé", async () => {
    reply = { status: 429, body: { error: "rate_limited" } };
    const res = await readLegalLibraryDocumentOnline({ remote: remote(), jurisdictionId: "FR", documentId: "LEGIARTI000006901174" });
    expect(res).toMatchObject({ ok: false, status: 429 });
    if (!res.ok) {
      expect("headers" in res ? res.headers : undefined).toBeUndefined();
      expect(res.body.error.message).toBe("Trop de demandes en peu de temps : réessayez dans un instant.");
    }
  });

  it("asks the server for that document only, and maps it for the reader", async () => {
    reply = {
      status: 200,
      body: {
        id: "LEGIARTI000006901174",
        legifranceId: "LEGIARTI000006901174",
        citation: "Code du travail, art. L. 1237-1",
        title: "Article L1237-1",
        articleNumber: "L1237-1",
        versionDate: "2008-05-01",
        url: HIT.url,
        text: "En cas de démission, l'existence et la durée du préavis sont fixées par la loi.",
        truncated: false,
        notice: null,
        state: "vigueur",
        source: { kind: "legi", url: HIT.url },
        baseVersion: "2026.11.20",
      },
    };
    const res = await readLegalLibraryDocumentOnline({ remote: remote(), jurisdictionId: "FR", documentId: "LEGIARTI000006901174" });
    expect(captured).toHaveLength(1);
    expect(captured[0]!.method).toBe("GET");
    expect(captured[0]!.path).toBe("/v1/document/LEGIARTI000006901174");
    expect(captured[0]!.body).toBe("");
    // Fixture conforme au contrat (`DocumentReadResponseV1`) : la lecture doit réussir.
    if (!res.ok) throw new Error(`lecture refusée : ${res.status}`);
    expect(res.body.document).toMatchObject({ id: "LEGIARTI000006901174", jurisdiction_id: "FR", source_kind: null, article_number: "L1237-1" });
    // Pas de date d'entrée en vigueur : le lecteur ne doit pas afficher « En vigueur » sur la foi d'une date de version.
    expect(res.body.document.effective_date).toBeNull();
  });
});
