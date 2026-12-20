// Écran Bibliothèque : le bouton « Décisions qui citent cet article » n'apparaît que si le serveur juridique annonce la
// capacité (index des citations entrantes ET visas de décisions). Service sans la lecture, ou erreur ⇒ masqué.
import { describe, expect, it } from "vitest";
import type { RemoteLegalSearchService } from "../../src/legal-remote/remote-search";
import { citingDecisionsCapabilityOnline } from "../../src/api/v1/praxia/legal-library/online";

const service = (over: Partial<RemoteLegalSearchService>): RemoteLegalSearchService => ({
  available: () => Promise.resolve(true),
  search: () => Promise.resolve([]),
  searchRaw: () => Promise.reject(new Error("inutile")),
  readArticle: () => Promise.reject(new Error("inutile")),
  ...over,
});

describe("citingDecisionsCapabilityOnline", () => {
  it("serveur qui annonce la capacité ⇒ citingDecisions: true", async () => {
    const res = await citingDecisionsCapabilityOnline({ remote: service({ citingDecisionsAvailable: () => Promise.resolve(true) }) });
    expect(res).toEqual({ ok: true, status: 200, body: { data: { citingDecisions: true } } });
  });

  it("capacité non annoncée ⇒ false", async () => {
    const res = await citingDecisionsCapabilityOnline({ remote: service({ citingDecisionsAvailable: () => Promise.resolve(false) }) });
    expect(res).toEqual({ ok: true, status: 200, body: { data: { citingDecisions: false } } });
  });

  it("service sans la lecture de capacité, ou lecture qui échoue ⇒ false (bouton masqué)", async () => {
    expect(await citingDecisionsCapabilityOnline({ remote: service({}) })).toMatchObject({ body: { data: { citingDecisions: false } } });
    const throwing = service({ citingDecisionsAvailable: () => Promise.reject(new Error("réseau")) });
    expect(await citingDecisionsCapabilityOnline({ remote: throwing })).toMatchObject({ body: { data: { citingDecisions: false } } });
  });
});
