// « Serveur seul » pour la France : ce qui se passe sans jeton, sans réseau, et avec un pack local installé.
import { describe, expect, it, vi } from "vitest";
import { ONLINE_LIBRARY_UNAVAILABLE_PROMPT, chooseLegalSearch, jurisdictionUndefinedPrompt, localPackAllowed, noLegalToolPrompt } from "../../../src/api/v1/praxia/agent/legal-search-mode";
import type { LegalApiConfig, TokenSource } from "../../../src/legal-remote/config";
import { LegalLibraryUnavailableError, createRemoteLegalSearchService } from "../../../src/legal-remote/remote-search";

const prepare = { detect: () => Promise.resolve({ entities: [] }), detectorStatus: () => ({ state: "ready" }) } as never;

function service(token: TokenSource, fetchImpl: typeof fetch) {
  const config: LegalApiConfig = { baseUrl: "https://legal-api.praxia.illith.com", host: "legal-api.praxia.illith.com", token };
  const svc = createRemoteLegalSearchService({}, { config, fetchImpl, prepare });
  if (!svc) throw new Error("service absent");
  return svc;
}
/** Source de jeton de l'app construite, réduite à son état : jeton, motif de refus, licence connue. */
const tokenSource = (o: { token: string | null; refusal: string | null; licensed: boolean }): TokenSource => ({
  get: () => Promise.resolve(o.token),
  invalidate: () => undefined,
  refusal: () => o.refusal,
  ready: () => o.token !== null || (o.refusal !== null ? o.refusal !== "no_license" : o.licensed),
});
/** Réseau coupé : un mock neuf par test, pour que « jamais appelé » ne dépende pas de l'ordre des tests. */
const networkDownMock = () => vi.fn(() => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;

describe("chooseLegalSearch — France, serveur seul", () => {
  it("no license on this Mac: no search tool at all, the lawyer is told, even with a local pack installed", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const remote = service(tokenSource({ token: null, refusal: "no_license", licensed: false }), fetchImpl);
    for (const localAvailable of [false, true]) {
      const choice = await chooseLegalSearch({ jurisdiction: "FR", localAvailable, remote });
      expect(choice).toEqual({ kind: "none", reason: "online_unavailable" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(ONLINE_LIBRARY_UNAVAILABLE_PROMPT).toContain("n'est pas disponible sur ce poste");
    expect(ONLINE_LIBRARY_UNAVAILABLE_PROMPT).toContain("dis-lui clairement");
    expect(ONLINE_LIBRARY_UNAVAILABLE_PROMPT).toContain("aucun outil de la bibliothèque juridique");
  });

  it("licensed but no network (portal unreachable): the tool answers with a clear message, never the local pack", async () => {
    const networkDown = networkDownMock();
    const remote = service(tokenSource({ token: null, refusal: "portal_unreachable", licensed: true }), networkDown);
    const choice = await chooseLegalSearch({ jurisdiction: "FR", localAvailable: true, remote });
    expect(choice.kind).toBe("remote");
    if (choice.kind !== "remote") return;
    const failure = await choice.service.search({ query: "préavis de démission" }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(LegalLibraryUnavailableError);
    expect((failure as Error).message).toContain("injoignable pour le moment");
    expect((failure as Error).message).toContain("signale-le à l'avocat");
    expect(networkDown).not.toHaveBeenCalled(); // sans jeton, rien ne part vers le serveur juridique
  });

  it("token in hand but the legal server is unreachable: same clear message", async () => {
    const down = vi.fn(() => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
    const remote = service(tokenSource({ token: "jeton-fictif-0123456789", refusal: null, licensed: true }), down); // gitleaks:allow
    const choice = await chooseLegalSearch({ jurisdiction: "FR", localAvailable: true, remote });
    if (choice.kind !== "remote") throw new Error("attendu : remote");
    const failure = await choice.service.search({ query: "préavis de démission" }).catch((e: unknown) => e);
    expect((failure as Error).message).toContain("injoignable pour le moment");
    expect(down).toHaveBeenCalledTimes(1);
  });

  it("free plan: the tool stays, to give the lawyer the reason", async () => {
    for (const [refusal, word] of [["plan_free", "offre gratuite"]] as const) {
      const remote = service(tokenSource({ token: null, refusal, licensed: true }), networkDownMock());
      const choice = await chooseLegalSearch({ jurisdiction: "FR", localAvailable: true, remote });
      if (choice.kind !== "remote") throw new Error("attendu : remote");
      const failure = await choice.service.search({ query: "préavis de démission" }).catch((e: unknown) => e);
      expect((failure as Error).message).toContain(word);
    }
  });

  it("an availability check that throws means no tool, not the local pack", async () => {
    const remote = { available: () => Promise.reject(new Error("panne")), search: vi.fn(), readArticle: vi.fn(), searchRaw: vi.fn() };
    expect(await chooseLegalSearch({ jurisdiction: "FR", localAvailable: true, remote })).toEqual({ kind: "none", reason: "online_unavailable" });
  });
});

describe("jamais le pack local français quand la recherche en ligne est en service", () => {
  it("the shared rule forbids the local French pack, for the search tool and for deep research alike", () => {
    const remote = { available: () => Promise.resolve(true), search: vi.fn(), readArticle: vi.fn(), searchRaw: vi.fn() };
    expect(localPackAllowed("FR", remote)).toBe(false);
    expect(localPackAllowed("FR", null)).toBe(true);
    expect(localPackAllowed("FR", undefined)).toBe(true);
    expect(localPackAllowed("CA-QC", remote)).toBe(true);
  });

  it("whatever the state of the online search, a French choice never carries a local jurisdiction", async () => {
    const states = [
      { token: null, refusal: "no_license", licensed: false },
      { token: null, refusal: "portal_unreachable", licensed: true },
      { token: null, refusal: "plan_free", licensed: true },
      { token: null, refusal: null, licensed: true },
      { token: "jeton-fictif-0123456789", refusal: null, licensed: true }, // gitleaks:allow
    ];
    for (const state of states) {
      const choice = await chooseLegalSearch({ jurisdiction: "FR", localAvailable: true, remote: service(tokenSource(state), networkDownMock()) });
      expect(choice.kind).not.toBe("local");
    }
  });
});

describe("chooseLegalSearch — hors « serveur seul »", () => {
  it("PRAXIA_LEGAL_API_DISABLED=1 really switches the online search off, and the local pack comes back", async () => {
    const remote = createRemoteLegalSearchService({ PRAXIA_LEGAL_API_DISABLED: "1" });
    expect(remote).toBeNull();
    expect(await chooseLegalSearch({ jurisdiction: "FR", localAvailable: true, remote })).toEqual({ kind: "local", jurisdictionId: "FR" });
  });

  it("online search switched off by the operator: the local pack, as before (explicit way back)", async () => {
    expect(await chooseLegalSearch({ jurisdiction: "FR", localAvailable: true, remote: null })).toEqual({ kind: "local", jurisdictionId: "FR" });
    expect(await chooseLegalSearch({ jurisdiction: "FR", localAvailable: false, remote: null })).toEqual({ kind: "none", reason: "no_library" });
  });

  it("another jurisdiction is not served online: local pack if installed, and the server is never asked", async () => {
    const available = vi.fn(() => Promise.resolve(true));
    const remote = { available, search: vi.fn(), readArticle: vi.fn(), searchRaw: vi.fn() };
    expect(await chooseLegalSearch({ jurisdiction: "CA-QC", localAvailable: true, remote })).toEqual({ kind: "local", jurisdictionId: "CA-QC" });
    expect(await chooseLegalSearch({ jurisdiction: "CA-QC", localAvailable: false, remote })).toEqual({ kind: "none", reason: "no_library" });
    expect(await chooseLegalSearch({ jurisdiction: undefined, localAvailable: false, remote })).toEqual({ kind: "none", reason: "no_jurisdiction" });
    expect(available).not.toHaveBeenCalled();
  });
});

describe("droit applicable non défini", () => {
  it("is never treated as France: no tool, the online search is not even asked, whatever is installed", async () => {
    const available = vi.fn(() => Promise.resolve(true));
    const remote = { available, search: vi.fn(), readArticle: vi.fn(), searchRaw: vi.fn() };
    for (const localAvailable of [false, true]) {
      for (const r of [remote, null]) {
        expect(await chooseLegalSearch({ jurisdiction: undefined, localAvailable, remote: r })).toEqual({ kind: "none", reason: "no_jurisdiction" });
      }
    }
    expect(available).not.toHaveBeenCalled();
  });

  it("in an open case the instruction names the field of that case; outside a case it points to a case", () => {
    const inCase = jurisdictionUndefinedPrompt(true);
    const noCase = jurisdictionUndefinedPrompt(false);
    for (const prompt of [inCase, noCase]) {
      expect(prompt).toContain("Le droit applicable n'est pas défini");
      expect(prompt).toContain("Ne suppose aucune juridiction");
      expect(prompt).toContain("« Modifier l'affaire », champ « Droit applicable »");
      expect(prompt).not.toMatch(/France|français/i); // la consigne ne nomme aucun pays
      // Un outil de recherche web peut exister : la consigne ne prétend pas qu'il n'y a « aucun outil » du tout.
      expect(prompt).not.toMatch(/AUCUN outil de recherche/i);
    }
    expect(inCase).toContain("dans cette affaire");
    expect(noCase).toContain("dans une affaire dont le droit applicable est choisi");
  });

  it("the instruction added to the system prompt follows the reason", () => {
    const o = { hasCase: true, notInstalledPrompt: "<<non installée>>" };
    expect(noLegalToolPrompt("online_unavailable", o)).toBe(ONLINE_LIBRARY_UNAVAILABLE_PROMPT);
    expect(noLegalToolPrompt("no_jurisdiction", o)).toBe(jurisdictionUndefinedPrompt(true));
    expect(noLegalToolPrompt("no_jurisdiction", { ...o, hasCase: false })).toBe(jurisdictionUndefinedPrompt(false));
    expect(noLegalToolPrompt("no_library", o)).toBe("<<non installée>>");
  });
});
