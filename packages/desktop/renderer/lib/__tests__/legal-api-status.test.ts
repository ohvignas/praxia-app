import { describe, expect, it } from "vitest";

import type { LegalApiHealth, LegalApiHealthResult } from "../../praxia-bridge.d";
import {
  LEGAL_API_POLL_MS,
  SOURCE_CATALOG,
  buildSourceRows,
  connectionOf,
  onlineJurisdictions,
  servedPackOf,
} from "../legal-api-status";

const AT = "2026-11-16T10:00:00.000Z";

const health = (over: Partial<LegalApiHealth> = {}): LegalApiHealth => ({
  ok: true,
  phase: "ready",
  baseVersion: "dila-legi-20261108",
  builtAt: "2026-11-16T04:01:43.813Z",
  sourceKind: "dila-legi",
  docCount: 45529,
  sources: null,
  ...over,
});
const ok = (h: LegalApiHealth): LegalApiHealthResult => ({ kind: "ok", checkedAt: AT, health: h });

describe("connectionOf", () => {
  it("checking before the first answer", () => {
    expect(connectionOf(null).state).toBe("checking");
  });
  it("connected when the server is ready", () => {
    expect(connectionOf(ok(health()))).toMatchObject({ state: "connected", label: "Connecté", tone: "success" });
  });
  it("offline when the server cannot be reached", () => {
    expect(connectionOf({ kind: "offline", checkedAt: AT })).toMatchObject({ state: "offline", label: "Hors ligne", tone: "muted" });
  });
  it("error on a bad answer, a failed load or a disabled remote search", () => {
    expect(connectionOf({ kind: "error", reason: "http", checkedAt: AT })).toMatchObject({ state: "error", label: "Erreur", tone: "error" });
    expect(connectionOf({ kind: "error", reason: "invalid_response", checkedAt: AT }).state).toBe("error");
    expect(connectionOf(ok(health({ ok: false, phase: "error" })))).toMatchObject({ state: "error", tone: "error" });
    expect(connectionOf({ kind: "error", reason: "disabled", checkedAt: AT })).toMatchObject({ state: "error", label: "Désactivée" });
  });
  it("starting while the server loads its base (not an error)", () => {
    expect(connectionOf(ok(health({ ok: false, phase: "loading" })))).toMatchObject({ state: "starting", tone: "warning" });
    expect(connectionOf(ok(health({ ok: false, phase: "starting" }))).state).toBe("starting");
  });
  it("every state explains itself in plain words", () => {
    for (const r of [null, ok(health()), { kind: "offline", checkedAt: AT } as const]) {
      expect(connectionOf(r).detail.length).toBeGreaterThan(10);
    }
  });
});

describe("servedPackOf", () => {
  it("reads version and update date from the live server", () => {
    expect(servedPackOf(ok(health()))).toEqual({ version: "dila-legi-20261108", updatedOn: "16 novembre 2026", documents: "45 529 documents" });
  });
  it("never invents values when they are missing or the server is unreachable", () => {
    expect(servedPackOf(ok(health({ baseVersion: null, builtAt: null, docCount: null })))).toEqual({
      version: null,
      updatedOn: null,
      documents: null,
    });
    expect(servedPackOf({ kind: "offline", checkedAt: AT })).toEqual({ version: null, updatedOn: null, documents: null });
    expect(servedPackOf(null)).toEqual({ version: null, updatedOn: null, documents: null });
  });
});

describe("buildSourceRows", () => {
  it("lists every catalogued source, each 'en préparation' when no data", () => {
    const rows = buildSourceRows(null);
    expect(rows.map((r) => r.key)).toEqual(SOURCE_CATALOG.map((s) => s.key));
    for (const r of rows) {
      expect(r.coverage).toBe("en préparation");
      expect(r.lastUpdate).toBe("en préparation");
      expect(r.ready).toBe(false);
    }
  });

  it("covers the sources asked for", () => {
    const labels = SOURCE_CATALOG.map((s) => s.label).join(" | ");
    for (const name of ["LEGI", "KALI", "CONSTIT", "Judilibre", "JADE", "Conseil d'État", "Assemblée nationale", "Sénat", "Débats", "BOFiP", "DILA"]) {
      expect(labels).toContain(name);
    }
  });

  it("shows coverage and date only when every member source reports them", () => {
    const rows = buildSourceRows(
      ok(
        health({
          sources: [
            { id: "kali", lastUpdate: "2026-11-15", documents: 10, coveragePercent: 98.4, served: null },
            { id: "bofip", lastUpdate: "2026-11-10", documents: 5, coveragePercent: null, served: null },
            // QE AN + Sénat dans deux lignes séparées ; débats = 2 membres dont 1 seul connu.
            { id: "dila-debats", lastUpdate: "2026-11-01", documents: 3, coveragePercent: 50, served: null },
          ],
        }),
      ),
    );
    const kali = rows.find((r) => r.key === "kali")!;
    expect(kali).toMatchObject({ coverage: "98\u00a0%", lastUpdate: "15 novembre 2026", ready: true });
    const bofip = rows.find((r) => r.key === "bofip")!;
    // Datée mais sans couverture publiée : la ligne est prête, la couverture est dite « non mesurée ».
    expect(bofip).toMatchObject({ coverage: "non mesurée", lastUpdate: "10 novembre 2026", state: "ready", ready: true });
    const debats = rows.find((r) => r.key === "debats")!;
    expect(debats).toMatchObject({ coverage: "en préparation", lastUpdate: "en préparation", ready: false });
  });

  it("multi-source rows: oldest date and lowest coverage (never overstated)", () => {
    const rows = buildSourceRows(
      ok(
        health({
          sources: [
            { id: "constit", lastUpdate: "2026-11-12", documents: 1, coveragePercent: 100, served: null },
            { id: "constit-legifrance", lastUpdate: "2026-11-15T06:00:00.000Z", documents: 1, coveragePercent: 90, served: null },
          ],
        }),
      ),
    );
    expect(rows.find((r) => r.key === "constit")).toMatchObject({ coverage: "90\u00a0%", lastUpdate: "12 novembre 2026", ready: true });
  });

  it("fallback without status file: the served LEGI index gives LEGI its date, never a coverage", () => {
    const rows = buildSourceRows(ok(health()));
    expect(rows.find((r) => r.key === "legi")).toMatchObject({ coverage: "en préparation", lastUpdate: "16 novembre 2026", ready: false });
    expect(rows.find((r) => r.key === "kali")).toMatchObject({ lastUpdate: "en préparation" });
  });

  it("reads the ids the server really emits: LEGI is served as dila-legifrance-open-data", () => {
    const rows = buildSourceRows(
      ok(health({ sources: [{ id: "dila-legifrance-open-data", lastUpdate: "2026-11-14", documents: 9, coveragePercent: 99.9, served: true }] })),
    );
    expect(rows.find((r) => r.key === "legi")).toMatchObject({ coverage: "100\u00a0%", lastUpdate: "14 novembre 2026", state: "ready" });
  });

  it("still reads the former registry ids, the served id winning when both are present", () => {
    const old = buildSourceRows(ok(health({ sources: [{ id: "legi", lastUpdate: "2026-11-10", documents: 1, coveragePercent: 80, served: null }] })));
    expect(old.find((r) => r.key === "legi")).toMatchObject({ coverage: "80\u00a0%", lastUpdate: "10 novembre 2026" });
    const both = buildSourceRows(
      ok(
        health({
          sources: [
            { id: "legi", lastUpdate: "2026-11-10", documents: 1, coveragePercent: 80, served: null },
            { id: "dila-legifrance-open-data", lastUpdate: "2026-11-14", documents: 9, coveragePercent: 95, served: null },
          ],
        }),
      ),
    );
    expect(both.find((r) => r.key === "legi")).toMatchObject({ coverage: "95\u00a0%", lastUpdate: "14 novembre 2026" });
  });

  it("a source absent from the served base is 'non servie', not 'en préparation'", () => {
    const rows = buildSourceRows(
      ok(
        health({
          sources: [
            { id: "kali", lastUpdate: "2026-11-15", documents: 10, coveragePercent: null, served: true },
            // Refusée à la fabrication : connue du fichier d'état, absente du manifeste signé.
            { id: "jade", lastUpdate: "2026-11-01", documents: 3, coveragePercent: 40, served: false },
          ],
        }),
      ),
    );
    expect(rows.find((r) => r.key === "jade")).toMatchObject({ coverage: "non servie", lastUpdate: "non servie", state: "not-served", ready: false });
    // Jamais citée par un serveur qui sait dire ce qu'il sert : non servie aussi.
    expect(rows.find((r) => r.key === "qe-an")).toMatchObject({ state: "not-served" });
    expect(rows.find((r) => r.key === "kali")).toMatchObject({ state: "ready", coverage: "non mesurée" });
  });

  it("a row with only some of its sources served is partial and says how many", () => {
    const rows = buildSourceRows(
      ok(
        health({
          sources: [
            { id: "constit", lastUpdate: "2026-11-12", documents: 1, coveragePercent: 100, served: true },
            { id: "constit-legifrance", lastUpdate: null, documents: null, coveragePercent: null, served: false },
          ],
        }),
      ),
    );
    const constit = rows.find((r) => r.key === "constit")!;
    expect(constit).toMatchObject({ state: "partial", ready: false, coverage: "100\u00a0%", lastUpdate: "12 novembre 2026" });
    expect(constit.note).toContain("1 fonds sur 2");
  });

  it("a served source without a date stays 'en préparation'", () => {
    const rows = buildSourceRows(ok(health({ sources: [{ id: "kali", lastUpdate: null, documents: null, coveragePercent: null, served: true }] })));
    expect(rows.find((r) => r.key === "kali")).toMatchObject({ state: "pending", coverage: "en préparation", lastUpdate: "en préparation" });
  });

  it("an unknown served flag in a list that has some is never turned into 'non servie' nor 'ready'", () => {
    const rows = buildSourceRows(
      ok(
        health({
          sources: [
            { id: "kali", lastUpdate: "2026-11-15", documents: 10, coveragePercent: 98.4, served: null },
            { id: "bofip", lastUpdate: "2026-11-15", documents: 1, coveragePercent: null, served: true },
          ],
        }),
      ),
    );
    expect(rows.find((r) => r.key === "kali")).toMatchObject({ state: "pending", lastUpdate: "15 novembre 2026" });
  });

  it("without served flags nothing is declared 'non servie'", () => {
    const rows = buildSourceRows(ok(health({ sources: [{ id: "kali", lastUpdate: "2026-11-15", documents: 10, coveragePercent: 98.4, served: null }] })));
    expect(rows.some((r) => r.state === "not-served")).toBe(false);
  });

  it("offline: nothing is claimed", () => {
    for (const r of buildSourceRows({ kind: "offline", checkedAt: AT })) expect(r.lastUpdate).toBe("en préparation");
  });
});

describe("jurisdictions and polling", () => {
  it("France only for now, with its flag; Québec planned", () => {
    expect(onlineJurisdictions()).toEqual([{ id: "FR", label: "France", flag: "🇫🇷", online: true }]);
  });
  it("refresh is reasonable (between 30 s and 5 min)", () => {
    expect(LEGAL_API_POLL_MS).toBeGreaterThanOrEqual(30_000);
    expect(LEGAL_API_POLL_MS).toBeLessThanOrEqual(300_000);
  });
});

describe("onlineLibraryInService", () => {
  it("is false only when the operator switched the online library off", async () => {
    const { onlineLibraryInService } = await import("../legal-api-status");
    const checkedAt = "2026-11-21T00:00:00.000Z";
    expect(onlineLibraryInService({ kind: "error", checkedAt, reason: "disabled" })).toBe(false);
    // Hors connexion ou serveur en panne : toujours « en service », jamais de repli sur un pack local.
    expect(onlineLibraryInService({ kind: "offline", checkedAt })).toBe(true);
    expect(onlineLibraryInService({ kind: "error", checkedAt, reason: "http" })).toBe(true);
  });
});
