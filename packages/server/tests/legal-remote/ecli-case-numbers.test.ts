// Suites de la PR 5 (plan 02 t2) : un ECLI au motif strict sort tel quel (identifiant public d'une décision), le reste
// de la phrase reste préparé comme avant ; la recherche de l'assistant refuse les numéros de dossier ; le délai du
// client de recherche couvre aussi la lecture du corps.
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setGlinerDetector } from "@praxia/pii-detector";
import { createRemoteLegalLibrary } from "../../src/legal-remote/client";
import type { LegalApiConfig } from "../../src/legal-remote/config";
import { prepareLegalQuery } from "../../src/legal-remote/prepare-query";
import { createRemoteLegalSearch, LegalLibraryUnavailableError } from "../../src/legal-remote/remote-search";
import type { RemoteLegalLibrary } from "../../src/legal-remote/client";

beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

const noDetect = { detect: () => Promise.resolve({ entities: [] }) } as unknown as Parameters<typeof prepareLegalQuery>[1];

describe("ECLI au motif strict", () => {
  it("un ECLI seul sort tel quel (Conseil constitutionnel, Cour de cassation, Conseil d'État)", async () => {
    for (const ecli of [
      "ECLI:FR:CC:2017:2017.676.QPC", "ECLI:FR:CC:2010:2010.605.DC", "ECLI:FR:CCASS:2020:SO00001", "ECLI:FR:CCASS:2019:C300123",
      "ECLI:FR:CECHR:2019:412345.20190312", "ECLI:FR:CE:2019:412345.20190312", "ECLI:FR:CAAPA:2019:19PA01234.20190312",
      "ECLI:FR:TAPAR:2019:1901234.20190312", "ECLI:FR:CC:1971:71.44.DC", "ECLI:FR:CESSR:2013:356789.20130712",
    ]) {
      expect(await prepareLegalQuery(ecli, noDetect), ecli).toEqual({ ok: true, query: ecli, removedCount: 0 });
    }
  });

  it("un ECLI dans une phrase : l'ECLI garde sa forme, un nom ailleurs est toujours retiré", async () => {
    const p = await prepareLegalQuery("portée de ECLI:FR:CC:2017:2017.676.QPC pour Maître Jeanne Dupuis", noDetect);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.query).toContain("ECLI:FR:CC:2017:2017.676.QPC");
    expect(p.query.toLowerCase()).not.toMatch(/jeanne|dupuis/);
  });

  it("ECLI en fin de phrase (suivi d'un point) : toujours reconnu", async () => {
    const p = await prepareLegalQuery("Portée de la décision ECLI:FR:CC:2017:2017.676.QPC.", noDetect);
    expect(p.ok && p.query.includes("ECLI:FR:CC:2017:2017.676.QPC")).toBe(true);
  });

  it("une détection GLiNER à l'intérieur de l'ECLI ne le mutile pas", async () => {
    const ecli = "ECLI:FR:CC:2017:2017.676.QPC";
    const detect = () => Promise.resolve({ entities: [{ start: 5, end: 10, type: "person", text: "FR:CC" }] });
    expect(await prepareLegalQuery(ecli, { detect } as never)).toEqual({ ok: true, query: ecli, removedCount: 0 });
  });

  it("faux ECLI portant un nom (juridiction ou numéro libres) : aucune exemption, le nom ne sort pas", async () => {
    for (const fake of ["ECLI:FR:DUPONT:2020:JEAN", "ECLI:FR:CC:2017:DUPONTJEAN.MARTIN", "ECLI:FR:CCASS:2020:DUPONT", "ECLI:FR:CE:2019:JEAN.20190312"]) {
      const p = await prepareLegalQuery(`portée de ${fake}`, noDetect);
      expect(p.ok && /DUPONT|JEAN|MARTIN/.test(p.query), fake).toBe(false);
    }
  });

  it("forme non stricte (« ECLI:Dupont ») : aucune exemption, refus comme avant", async () => {
    const p = await prepareLegalQuery("ECLI:Dupont Jean", noDetect);
    expect(p.ok && p.query.includes("Dupont")).toBe(false);
  });
});

describe("chercher_bibliotheque_juridique : numéros de dossier", () => {
  it("numéro de pourvoi, de requête ou de RG ⇒ refus clair, rien n'est envoyé ; ECLI et loi passent", async () => {
    const sent: string[] = [];
    const lib: RemoteLegalLibrary = {
      host: "h",
      search: (q) => (sent.push(q), Promise.resolve({ ok: true, data: { baseVersion: "b", semantic: "fts-only", hits: [] }, coldStart: false })),
    };
    const search = createRemoteLegalSearch(lib);
    for (const query of ["licenciement pourvoi 17-21.044", "CAA Paris n° 19PA01234", "CA Aix RG 19/01234", "pourvoi n° １７-２１.０４４", "ECLI:FR:XX:2019:412345 requête 412345"]) {
      await expect(search({ query }), query).rejects.toThrow(LegalLibraryUnavailableError);
      await expect(search({ query })).rejects.toThrow(/numéro de pourvoi/);
    }
    expect(sent).toEqual([]);
    await search({ query: "ECLI:FR:CC:2017:2017.676.QPC" });
    await search({ query: "loi n° 2008-596" });
    expect(sent).toEqual(["ECLI:FR:CC:2017:2017.676.QPC", "loi n° 2008-596"]);
  });
});

describe("client de recherche : délai couvrant le corps", () => {
  let server: Server;
  let baseUrl = "";
  let stall = false;
  beforeAll(async () => {
    server = createServer((_req, res: ServerResponse) => {
      res.writeHead(200, { "content-type": "application/json" });
      if (stall) return void res.write('{"baseVersion":');
      res.end("{}");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("corps qui ne finit jamais ⇒ timeout", async () => {
    stall = true;
    const config: LegalApiConfig = { baseUrl, host: "127.0.0.1", token: { get: () => Promise.resolve("t"), invalidate: () => undefined } };
    const p = await prepareLegalQuery("faute grave", noDetect);
    if (!p.ok) throw new Error("prepare");
    const res = await createRemoteLegalLibrary({ config, timeoutMs: 300 }).search(p.query);
    expect(res).toEqual({ ok: false, error: "timeout" });
  });
});
