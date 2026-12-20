/**
 * Lecture d'un article entier (`lire_article` → `GET /v1/document/:id`) et garde des citations.
 *
 * Problème mesuré : l'extrait de recherche est plafonné à 300 caractères ; un chiffre situé plus loin dans
 * l'article (« entre 3 et 5 mois », « deux mois ») n'était jamais prouvé, donc masqué. Une fois l'article lu
 * en entier, la garde l'accepte ; un chiffre absent du texte récupéré reste masqué.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { ToolSet } from "ai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CITATION_MASK } from "../../../src/api/v1/praxia/agent/citation-guard";
import { createCitationSources, guardTools, READ_TOOL_NAMES, toolProof } from "../../../src/api/v1/praxia/agent/citation-sources";
import { buildAgentTools } from "../../../src/api/v1/praxia/agent/tools";
import type { AgentToolDeps } from "../../../src/api/v1/praxia/agent/tool-deps";
import type { LegalApiConfig } from "../../../src/legal-remote/config";
import { createRemoteDocumentReader } from "../../../src/legal-remote/read-document";
import { createRemoteArticleReader } from "../../../src/legal-remote/remote-search";
import { c, joined, partChunks, runStream, splits } from "./citation-stream-helpers";

const ID = "dila-legi-LEGIARTI000006901112";
/** Clé de version réelle des bases serveur (pack-row-adapters.ts : `legi:${articleId}`). */
const SERVER_ID = "legi:LEGIARTI000006901112";
const FULL_TEXT =
  "Lorsque le licenciement n'est pas motivé par une faute grave, le salarié a droit : " +
  "1° S'il justifie chez le même employeur d'une ancienneté de services continus inférieure à six mois, à un préavis dont la durée est déterminée par la loi, la convention ou l'accord collectif de travail ou, à défaut, par les usages pratiqués dans la localité et la profession ; " +
  "2° S'il justifie chez le même employeur d'une ancienneté de services continus comprise entre six mois et moins de deux ans, à un préavis d'un mois ; " +
  "3° S'il justifie chez le même employeur d'une ancienneté de services continus d'au moins deux ans, à un préavis de deux mois.";

// Réponse de recherche : l'extrait (300 caractères au plus) s'arrête avant « préavis de deux mois ».
const SNIPPET = `${FULL_TEXT.slice(0, 280)}…`;
const searchResponse = {
  count: 1,
  results: [
    {
      id: ID,
      citation: "Code du travail, art. L1234-1",
      title: "Article L1234-1",
      snippet: SNIPPET,
      url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006901112",
      articleNumber: "L1234-1",
    },
  ],
};

const documentResponse = {
  baseVersion: "dila-legi-20261108",
  id: ID,
  legifranceId: "LEGIARTI000006901112",
  citation: "Code du travail, art. L1234-1",
  title: "Article L1234-1",
  articleNumber: "L1234-1",
  versionDate: "2008-05-01",
  state: "vigueur",
  notice: null,
  url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006901112",
  source: { kind: "dila-legi", url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006901112" },
  text: FULL_TEXT,
  truncated: false,
};

// Faux serveur juridique : GET /v1/document/:id (Bearer exigé, 404 pour un id inconnu).
const TOKEN = "pla1.test.fake-token-value.sig";
let server: Server;
let config: LegalApiConfig;
const seen: { path: string | undefined; method: string | undefined; auth: string | undefined }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ path: req.url, method: req.method, auth: req.headers.authorization });
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: "unauthorized" });
    if (req.method === "GET" && req.url === `/v1/document/${ID}`) return send(200, documentResponse);
    if (req.method === "GET" && req.url === `/v1/document/${encodeURIComponent(SERVER_ID)}`) {
      return send(200, { ...documentResponse, id: SERVER_ID, source: { ...documentResponse.source, kind: "server-bases" } });
    }
    return send(404, { error: "not_found" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as AddressInfo).port;
  config = {
    baseUrl: `http://127.0.0.1:${port}`,
    host: "127.0.0.1",
    token: { get: () => Promise.resolve(TOKEN), invalidate: () => undefined },
  };
});

afterAll(() => {
  server?.close();
});

type Exec = { execute: (i: unknown, o: unknown) => Promise<unknown> };

function agentTools(readLegalArticle: AgentToolDeps["readLegalArticle"], hitId = ID): ToolSet {
  const deps = {
    searchLegalLibrary: () => Promise.resolve(searchResponse.results.map((r) => ({ ...r, id: hitId }))),
    ...(readLegalArticle ? { readLegalArticle } : {}),
  } as unknown as AgentToolDeps;
  const built = buildAgentTools(deps) as unknown as ToolSet;
  return { chercher_bibliotheque_juridique: built.chercher_bibliotheque_juridique!, ...(built.lire_article ? { lire_article: built.lire_article } : {}) };
}

const QUESTION = "Quel préavis pour un salarié ?";
const SEARCH_INPUT = { query: "préavis licenciement ancienneté" };

async function answerAfter(withRead: boolean, answer: string, hitId = ID): Promise<string[]> {
  const read = createRemoteArticleReader(createRemoteDocumentReader({ config }));
  const sources = createCitationSources("");
  const guarded = guardTools(agentTools(withRead ? read : undefined, hitId), sources) as Record<string, Exec>;
  const search = await guarded.chercher_bibliotheque_juridique!.execute(SEARCH_INPUT, { toolCallId: "s1", messages: [] });
  const chunks = [
    c({ type: "tool-input-start", toolCallId: "s1", toolName: "chercher_bibliotheque_juridique" }),
    c({ type: "tool-input-available", toolCallId: "s1", toolName: "chercher_bibliotheque_juridique", input: SEARCH_INPUT }),
    c({ type: "tool-output-available", toolCallId: "s1", output: search }),
  ];
  if (withRead) {
    // L'id lu est celui que la recherche a renvoyé.
    const id = (search as { results?: Array<{ id?: string }> }).results?.[0]?.id ?? hitId;
    const out = await guarded.lire_article!.execute({ id }, { toolCallId: "r1", messages: [] });
    chunks.push(
      c({ type: "tool-input-start", toolCallId: "r1", toolName: "lire_article" }),
      c({ type: "tool-input-available", toolCallId: "r1", toolName: "lire_article", input: { id } }),
      c({ type: "tool-output-available", toolCallId: "r1", output: out }),
    );
  }
  const texts: string[] = [];
  for (const pieces of splits(answer)) {
    const out = await runStream([...chunks, ...partChunks("text", pieces)], { question: QUESTION, sources });
    texts.push(joined(out, "text"));
  }
  return texts;
}

describe("lire_article : article entier depuis le serveur juridique", () => {
  it("est déclaré comme outil de lecture (sa sortie est une source)", () => {
    expect(READ_TOOL_NAMES.has("lire_article")).toBe(true);
  });

  it("n'est exposé qu'avec la lecture distante câblée", () => {
    expect(Object.keys(agentTools(undefined))).not.toContain("lire_article");
    expect(Object.keys(agentTools(() => Promise.resolve({ found: false as const, message: "x" })))).toContain("lire_article");
  });

  it("lit l'article entier (Bearer, chemin encodé), avec id Légifrance, date de version et source", async () => {
    seen.length = 0;
    const read = createRemoteArticleReader(createRemoteDocumentReader({ config }));
    const out = await read({ id: ID });
    expect(out.found).toBe(true);
    if (!out.found) return;
    expect(out.text).toContain("préavis de deux mois");
    expect(out.legifranceId).toBe("LEGIARTI000006901112");
    expect(out.versionDate).toBe("2008-05-01");
    expect(seen).toEqual([{ path: `/v1/document/${ID}`, method: "GET", auth: `Bearer ${TOKEN}` }]);
  });

  it("id inconnu : message clair (404) ; id malformé : rien n'est envoyé", async () => {
    seen.length = 0;
    const read = createRemoteArticleReader(createRemoteDocumentReader({ config }));
    const unknown = await read({ id: "dila-legi-LEGIARTI000099999999" });
    expect(unknown.found).toBe(false);
    if (!unknown.found) expect(unknown.message).toMatch(/introuvable/);
    expect(seen.length).toBe(1);
    for (const bad of ["../../etc/passwd", "x' OR '1'='1", "Dupont Jean", "Dupont_Jean_licencie", "a/b", ""]) {
      const res = await read({ id: bad });
      expect(res.found).toBe(false);
    }
    expect(seen.length).toBe(1);
  });

  it("sans lecture complète, le chiffre au-delà de l'extrait est masqué (problème d'origine)", async () => {
    for (const text of await answerAfter(false, "Le préavis est de deux mois (article L1234-1 du Code du travail).")) {
      expect(text).not.toContain("deux mois");
      expect(text).toContain(CITATION_MASK);
    }
  });

  it("après lecture complète, la garde accepte le chiffre de l'article ; un chiffre inventé reste masqué", async () => {
    const answer =
      "Au-delà de deux ans d'ancienneté, le préavis est de deux mois (article L1234-1 du Code du travail).\n\n" +
      "Pour une ancienneté de dix ans, il serait de huit mois.";
    for (const text of await answerAfter(true, answer)) {
      expect(text).toContain("préavis est de deux mois (article L1234-1 du Code du travail)");
      expect(text).not.toContain("huit mois");
      expect(text).toContain(CITATION_MASK);
    }
  });

  it("un article absent du texte récupéré reste masqué", async () => {
    for (const text of await answerAfter(true, "Voir aussi l'article L1234-9 du Code du travail.")) {
      expect(text).not.toMatch(/L1234-9/);
      expect(text).toContain(CITATION_MASK);
    }
  });

  it("id libre côté client (nom de client) : refusé sans aucun appel réseau", async () => {
    seen.length = 0;
    const read = createRemoteArticleReader(createRemoteDocumentReader({ config }));
    const res = await read({ id: "Dupont_Jean_licencie" });
    expect(res.found).toBe(false);
    expect(seen.length).toBe(0);
  });

  it("les métadonnées (id, date de version, url, notice) ne sont jamais des preuves", () => {
    const proof = JSON.stringify(
      toolProof(
        { found: true, ...documentResponse, notice: "Version modifiée le 3 mars 2021" },
        { id: ID },
        "lire_article",
      ),
    );
    expect(proof).not.toContain("2008-05-01");
    expect(proof).not.toContain("3 mars 2021");
    expect(proof).not.toContain("LEGIARTI000006901112");
    expect(proof).toContain("préavis de deux mois");
    const searchProof = JSON.stringify(
      toolProof(
        { results: [{ ...searchResponse.results[0], notice: "Abrogé le 1er mai 2008", versionDate: "2008-05-01" }] },
        SEARCH_INPUT,
        "chercher_bibliotheque_juridique",
      ),
    );
    expect(searchProof).not.toContain("2008");
    expect(searchProof).not.toContain("legifrance.gouv.fr");
    expect(searchProof).toContain("Article L1234-1");
    const mcpProof = JSON.stringify(
      toolProof(
        { content: [{ type: "text", text: JSON.stringify({ results: [{ title: "Article L1234-1", url: "https://x.test/2008", versionDate: "2008-05-01" }] }) }] },
        SEARCH_INPUT,
        "chercher_bibliotheque_juridique",
      ),
    );
    expect(mcpProof).toContain("Article L1234-1");
    expect(mcpProof).not.toContain("2008");
  });

  it("non-régression : la date de version de l'article lu ne prouve pas une décision inventée", async () => {
    for (const text of await answerAfter(true, "Voir Cass. soc., 1er mai 2008, sur ce point.")) {
      expect(text).not.toContain("1er mai 2008");
      expect(text).toContain(CITATION_MASK);
    }
  });

  it("le texte lu ne prouve un chiffre que sous la citation de l'article lu", async () => {
    for (const text of await answerAfter(true, "Selon l'article L. 1234-9 du Code du travail, le préavis est de deux mois.")) {
      expect(text).not.toContain("deux mois");
      expect(text).toContain(CITATION_MASK);
    }
    for (const text of await answerAfter(true, "Selon l'article L. 1234-1 du Code du travail, le préavis est de deux mois.")) {
      expect(text).toContain("deux mois");
    }
  });

  it("une lettre seule suivie d'un point termine la phrase (« le cas A. »)", async () => {
    const answer = "Selon l'article L. 1234-1 du Code du travail, voir le cas A. Pour la clause pénale, le délai est de deux mois.";
    for (const text of await answerAfter(true, answer)) {
      expect(text).not.toContain("deux mois");
      expect(text).toContain(CITATION_MASK);
    }
  });

  it("de bout en bout avec un id des bases serveur (legi:LEGIARTI…) : recherche, lecture, chiffre visible", async () => {
    seen.length = 0;
    const read = createRemoteArticleReader(createRemoteDocumentReader({ config }));
    const out = await read({ id: SERVER_ID });
    expect(out.found).toBe(true);
    expect(seen).toEqual([{ path: `/v1/document/${encodeURIComponent(SERVER_ID)}`, method: "GET", auth: `Bearer ${TOKEN}` }]);
    const answer = "Au-delà de deux ans d'ancienneté, le préavis est de deux mois (article L1234-1 du Code du travail).";
    for (const text of await answerAfter(true, answer, SERVER_ID)) {
      expect(text).toContain("préavis est de deux mois (article L1234-1 du Code du travail)");
    }
  });
});
