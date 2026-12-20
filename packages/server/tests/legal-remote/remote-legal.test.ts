import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { LEGAL_API_HOST } from "@praxia/outbound-firewall";
import { createRemoteLegalLibrary, type RemoteLegalLibrary } from "../../src/legal-remote/client";
import {
  createFileTokenSource,
  DEFAULT_LEGAL_API_URL,
  normalizeBaseUrl,
  resolveLegalApiConfig,
  type LegalApiConfig,
  type TokenSource,
} from "../../src/legal-remote/config";
import { prepareLegalQuery, type PreparedQuery } from "../../src/legal-remote/prepare-query";
import {
  createRemoteLegalSearch,
  createRemoteLegalSearchService,
  LegalLibraryUnavailableError,
} from "../../src/legal-remote/remote-search";
import { buildAgentTools } from "../../src/api/v1/praxia/agent/tools";
import type { AgentToolDeps } from "../../src/api/v1/praxia/agent/tool-deps";
import { setGlinerDetector } from "@praxia/pii-detector";

// T12 : envoi en ligne / juridique en mode strict ⇒ un GLiNER (ici vide) doit être enregistré.
beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));


const TOKEN = "pla1.test.fake-token-value.sig";

const SEARCH_OK = {
  baseVersion: "2026-11-15",
  semantic: "used",
  hits: [
    {
      id: "legi:LEGIARTI000006901112",
      workId: "legi:LEGITEXT000006072050",
      citation: "Code du travail, art. L1234-1",
      title: "Code du travail - Article L1234-1",
      snippet: "Lorsque le licenciement n'est pas motivé par une faute grave, le salarié a droit à un préavis…",
      url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006901112",
      articleNumber: "L1234-1",
      state: "vigueur",
      notice: null,
      matchedBy: ["bm25", "vector"],
      officialIds: [{ scheme: "legiarti", value: "LEGIARTI000006901112" }],
    },
    {
      id: "judilibre:abc",
      workId: "judilibre:abc",
      citation: "Cass. soc., 12 mars 2024, n° 22-12.345",
      title: "Cour de cassation, chambre sociale",
      snippet: "La faute grave est celle qui rend impossible le maintien du salarié dans l'entreprise.",
      url: "https://www.courdecassation.fr/decision/abc",
      articleNumber: null,
      state: "vigueur",
      notice: "Arrêt cassé partiellement",
      matchedBy: ["bm25"],
      officialIds: [],
    },
  ],
};

interface Recorded {
  path: string | undefined;
  method: string | undefined;
  auth: string | undefined;
  body: string;
}

let server: Server;
let baseUrl: string;
const recorded: Recorded[] = [];
let handler: (req: IncomingMessage, res: ServerResponse, body: string) => void = () => {};

function staticToken(value: string | null = TOKEN): TokenSource & { invalidations: number } {
  const src = {
    invalidations: 0,
    get: () => Promise.resolve(value),
    invalidate: () => {
      src.invalidations++;
    },
  };
  return src;
}

function config(token: TokenSource = staticToken()): LegalApiConfig {
  return { baseUrl, host: "127.0.0.1", token };
}

function lib(o: { token?: TokenSource; timeoutMs?: number } = {}): RemoteLegalLibrary {
  return createRemoteLegalLibrary({ config: config(o.token), ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}) });
}

async function prepared(text: string): Promise<PreparedQuery> {
  const p = await prepareLegalQuery(text);
  if (!p.ok) throw new Error(`prepare failed: ${p.reason}`);
  return p.query;
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString("utf8")));
    req.on("end", () => {
      recorded.push({ path: req.url, method: req.method, auth: req.headers.authorization, body });
      handler(req, res, body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  recorded.length = 0;
  handler = (_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(SEARCH_OK));
  };
});

describe("prepareLegalQuery — pseudonymisation obligatoire", () => {
  it("retire « Maître Jeanne Dupuis » et « M. Karim Benali » et garde le droit", async () => {
    const p = await prepareLegalQuery(
      "Maître Jeanne Dupuis, client M. Karim Benali : un licenciement pour faute grave est-il possible pendant un arrêt maladie ?",
    );
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    for (const leaked of ["Jeanne", "Dupuis", "Karim", "Benali", "Maître"]) {
      expect(p.query.toLowerCase()).not.toContain(leaked.toLowerCase());
    }
    expect(p.query).toContain("licenciement pour faute grave");
    expect(p.query).toContain("arrêt maladie");
  });

  it("retire un nom sans civilité en tête de phrase et une société", async () => {
    const p = await prepareLegalQuery("Karim Benali, salarié de la SARL Durand, conteste son licenciement");
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.query).not.toMatch(/karim|benali|durand/i);
    expect(p.query).toContain("conteste son licenciement");
  });

  it("garde les références juridiques (article, code, juridiction, pourvoi)", async () => {
    const p = await prepareLegalQuery(
      "Portée de l'article L. 1234-1 du Code du travail selon Cass. soc., 12 mars 2024, n° 22-12.345 et le Conseil d'État",
    );
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.query).toContain("L. 1234-1");
    expect(p.query).toContain("Code du travail");
    expect(p.query).toContain("Cass. soc.");
    expect(p.query).toContain("22-12.345");
    expect(p.query).toContain("Conseil d'État");
  });

  it("retire email, téléphone et IBAN", async () => {
    const p = await prepareLegalQuery(
      "rupture conventionnelle, écrire à jean.dupont@example.fr ou au 06 12 34 56 78, IBAN FR76 3000 6000 0112 3456 7890 189",
    );
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.query).not.toMatch(/example\.fr|06 12|FR76/);
    expect(p.query).toContain("rupture conventionnelle");
  });

  it("refuse quand il ne reste rien de juridique", async () => {
    const p = await prepareLegalQuery("Maître Jeanne Dupuis");
    expect(p).toMatchObject({ ok: false, reason: "empty_after_redaction" });
  });

  it("B1 : un mot à majuscule inconnu, seul en tête de phrase, fait refuser l'envoi (jamais gardé)", async () => {
    for (const q of [
      "Lemarchand a signé une rupture conventionnelle, quel délai de rétractation ?",
      "préavis payé. Lemarchand conteste son licenciement.",
    ]) {
      const p = await prepareLegalQuery(q);
      expect(p).toMatchObject({ ok: false, reason: "possible_name" });
    }
  });

  it("B1 : les débuts de phrase usuels d'une question de droit passent", async () => {
    for (const q of [
      "Mon client conteste son licenciement pour faute grave",
      "Faut-il un préavis en cas de rupture conventionnelle ?",
      "Portée de l'article L. 1234-1 du Code du travail",
    ]) {
      expect((await prepareLegalQuery(q)).ok).toBe(true);
    }
  });

  it("une question abstraite passe inchangée", async () => {
    const q = "licenciement pour faute grave d'une salariée enceinte";
    const p = await prepareLegalQuery(q);
    expect(p).toMatchObject({ ok: true, query: q });
  });

  it("search refuse une chaîne brute au typage", () => {
    expectTypeOf<Parameters<RemoteLegalLibrary["search"]>[0]>().not.toEqualTypeOf<string>();
    expectTypeOf<string>().not.toMatchTypeOf<Parameters<RemoteLegalLibrary["search"]>[0]>();
  });
});

describe("requête sortante vers le faux serveur juridique", () => {
  it("PREUVE : la requête envoyée ne contient ni « Jeanne Dupuis » ni « Karim Benali »", async () => {
    const service = createRemoteLegalSearchService({}, { config: config() });
    expect(service).not.toBeNull();
    const results = await service!.search({
      query: "Maître Jeanne Dupuis, client M. Karim Benali : préavis en cas de licenciement pour faute grave ?",
    });
    expect(recorded).toHaveLength(1);
    const sent = recorded[0]!;
    expect(sent.method).toBe("POST");
    expect(sent.path).toBe("/v1/search");
    for (const leaked of ["Jeanne", "Dupuis", "Karim", "Benali"]) {
      expect(sent.body.toLowerCase()).not.toContain(leaked.toLowerCase());
    }
    const body = JSON.parse(sent.body) as { jurisdiction: string; query: string; k: number };
    expect(body.jurisdiction).toBe("FR");
    expect(body.query).toContain("licenciement pour faute grave");
    expect(sent.auth).toBe(`Bearer ${TOKEN}`);
    // Les sources restent citables (citation, titre, lien) pour la garde des citations.
    expect(results[0]).toEqual({
      // Identifiant serveur : permet de lire l'article entier (`lire_article`).
      id: "legi:LEGIARTI000006901112",
      citation: "Code du travail, art. L1234-1",
      title: "Code du travail - Article L1234-1",
      snippet: SEARCH_OK.hits[0]!.snippet,
      url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006901112",
      articleNumber: "L1234-1",
    });
    expect(results[1]?.snippet).toContain("— Arrêt cassé partiellement");
  });

  it("le pare-feu bloque un corps avec une donnée personnelle résiduelle, sans aucun appel", async () => {
    const res = await lib().search("contacter jean.dupont@example.fr" as PreparedQuery);
    expect(res).toEqual({ ok: false, error: "blocked_by_firewall" });
    expect(recorded).toHaveLength(0);
  });

  it("le pare-feu refuse un hôte autre que celui du serveur juridique (ici l'ancien hôte Fly)", async () => {
    const other = createRemoteLegalLibrary({ config: { ...config(), host: "legal-api-exemple.fly.dev" } });
    const res = await other.search(await prepared("faute grave"));
    expect(res).toEqual({ ok: false, error: "blocked_by_firewall" });
    expect(recorded).toHaveLength(0);
  });

  it("relit le jeton une fois sur 401 puis abandonne", async () => {
    handler = (_req, res) => {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "unauthorized" }));
    };
    const token = staticToken();
    const res = await lib({ token }).search(await prepared("faute grave"));
    expect(res).toEqual({ ok: false, error: "unauthorized" });
    expect(recorded).toHaveLength(2);
    expect(token.invalidations).toBe(1);
  });

  it("réponse mal formée → invalid_response", async () => {
    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ hits: [{ citation: 1 }] }));
    };
    expect(await lib().search(await prepared("faute grave"))).toEqual({ ok: false, error: "invalid_response" });
  });

  it("serveur en panne (500) → message clair à l'agent, pas de crash", async () => {
    handler = (_req, res) => {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "internal" }));
    };
    const search = createRemoteLegalSearch(lib());
    await expect(search({ query: "faute grave" })).rejects.toBeInstanceOf(LegalLibraryUnavailableError);
    const tools = buildAgentTools({ searchLegalLibrary: search } as unknown as AgentToolDeps);
    const out = (await (tools.chercher_bibliotheque_juridique as unknown as {
      execute: (i: unknown) => Promise<{ count: number; error?: string }>;
    }).execute({ query: "faute grave" })) as { count: number; results: unknown[]; error?: string };
    expect(out.count).toBe(0);
    expect(out.error).toMatch(/injoignable/);
    expect(out.error).not.toContain(TOKEN);
  });

  it("serveur trop lent → timeout", async () => {
    handler = () => {
      /* ne répond jamais */
    };
    expect(await lib({ timeoutMs: 150 }).search(await prepared("faute grave"))).toEqual({ ok: false, error: "timeout" });
  });

  it("serveur éteint → unreachable", async () => {
    const dead = createRemoteLegalLibrary({ config: { baseUrl: "http://127.0.0.1:1", host: "127.0.0.1", token: staticToken() } });
    expect(await dead.search(await prepared("faute grave"))).toEqual({ ok: false, error: "unreachable" });
  });

  it("sans jeton → disabled, aucun appel ; le service se dit indisponible", async () => {
    expect(await lib({ token: staticToken(null) }).search(await prepared("faute grave"))).toEqual({
      ok: false,
      error: "disabled",
    });
    expect(recorded).toHaveLength(0);
    const service = createRemoteLegalSearchService({}, { config: config(staticToken(null)) });
    expect(await service!.available()).toBe(false);
  });
});

describe("configuration", () => {
  it("URL par défaut https, surchargée par PRAXIA_LEGAL_API_URL", () => {
    expect(resolveLegalApiConfig({}, staticToken())?.baseUrl).toBe(DEFAULT_LEGAL_API_URL);
    // Adresse par défaut : notre domaine, et le même hôte que celui de la liste blanche du pare-feu sortant.
    expect(DEFAULT_LEGAL_API_URL).toBe("https://legal-api.praxia.illith.com");
    expect(resolveLegalApiConfig({}, staticToken())?.host).toBe(LEGAL_API_HOST);
    expect(resolveLegalApiConfig({ PRAXIA_LEGAL_API_URL: "http://127.0.0.1:8080/" }, staticToken())).toMatchObject({
      baseUrl: "http://127.0.0.1:8080",
      host: "127.0.0.1",
    });
    // Tout autre hôte désactive la recherche distante : ni la question ni le jeton ne partent ailleurs.
    for (const url of ["https://legal.example.org/", "https://legal-api-exemple.fly.dev", "https://legal-api.praxia.illith.com.evil.org", "https://x.legal-api.praxia.illith.com"]) {
      expect(resolveLegalApiConfig({ PRAXIA_LEGAL_API_URL: url }, staticToken())).toBeNull();
    }
    expect(resolveLegalApiConfig({ PRAXIA_LEGAL_API_URL: "https://LEGAL-API.praxia.illith.com" }, staticToken())?.host).toBe(LEGAL_API_HOST);
    expect(resolveLegalApiConfig({ PRAXIA_LEGAL_API_DISABLED: "1" }, staticToken())).toBeNull();
  });

  it("refuse http hors boucle locale, un chemin et des identifiants dans l'URL", () => {
    expect(normalizeBaseUrl("http://legal.example.org")).toBeNull();
    expect(normalizeBaseUrl("https://legal.example.org/v1")).toBeNull();
    expect(normalizeBaseUrl("https://user:pw@legal.example.org")).toBeNull();
    expect(normalizeBaseUrl("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
  });

  it("jeton : variable d'environnement prioritaire, sinon fichier, absent → null", async () => {
    expect(await createFileTokenSource({ env: { PRAXIA_LEGAL_API_TOKEN: " abc " }, readFile: () => "file" }).get()).toBe("abc");
    expect(await createFileTokenSource({ env: {}, file: "/x", readFile: () => "tok\n" }).get()).toBe("tok");
    expect(
      await createFileTokenSource({
        env: {},
        file: "/nope",
        readFile: () => {
          throw new Error("ENOENT");
        },
      }).get(),
    ).toBeNull();
  });
});
