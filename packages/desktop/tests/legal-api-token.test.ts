import { describe, expect, it, vi } from "vitest";

import {
  TOKEN_REPLY,
  TOKEN_REQUEST,
  attachLegalApiTokenBridge,
  legalApiTokenEnv,
  requestLegalApiToken,
  type TokenOutcome,
} from "../electron/legal-api-token";

const TOKEN = `pla1.k1.${"a".repeat(40)}.${"b".repeat(43)}`;
const NOW = 1_800_000_000_000;
const NOW_SEC = NOW / 1000;
const KEY = "cle-de-licence-fictive";

const reply = (status: number, body: unknown): typeof fetch =>
  vi.fn(() => Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }))) as unknown as typeof fetch;
const ask = (fetchImpl: typeof fetch, licenseKey: string | null = KEY) =>
  requestLegalApiToken({ portalUrl: "https://praxia.illith.com/", licenseKey, deviceId: "device-0001", fetchImpl, now: () => NOW });

describe("requestLegalApiToken", () => {
  it("posts the license key and the device id to the portal route and returns the token", async () => {
    const fetchImpl = reply(200, { token: TOKEN, expiresAt: NOW_SEC + 900 });
    expect(await ask(fetchImpl)).toEqual({ token: TOKEN, expiresAt: NOW_SEC + 900 });
    const [url, init] = (fetchImpl as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0]!;
    expect(url).toBe("https://praxia.illith.com/api/legal-api-token");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ key: KEY, deviceId: "device-0001" });
    expect(init.redirect).toBe("error");
    // La clé ne part que dans le corps : jamais dans l'URL ni dans un en-tête.
    expect(url).not.toContain(KEY);
    expect(JSON.stringify(init.headers)).not.toContain(KEY);
  });

  it("never calls the portal when no license is stored", async () => {
    const fetchImpl = reply(200, {});
    expect(await ask(fetchImpl, null)).toEqual({ refused: "no_license" });
    expect(await ask(fetchImpl, "")).toEqual({ refused: "no_license" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("maps each portal refusal to its reason", async () => {
    // `payment_overdue` n'est plus émis par le portail (aucun délai de grâce) : motif inconnu, refus de licence.
    expect(await ask(reply(402, { error: "legal_api_not_entitled", reason: "payment_overdue" }))).toEqual({ refused: "license_invalid" });
    // Offre gratuite (résilié ou statut inattendu) : `plan_free` tel quel, plus jamais traduit en « abonnement résilié ».
    expect(await ask(reply(402, { error: "legal_api_not_entitled", reason: "plan_free" }))).toEqual({ refused: "plan_free" });
    // L'ancien motif n'est plus émis par le portail : inconnu, il vaut refus de licence.
    expect(await ask(reply(402, { error: "legal_api_not_entitled", reason: "subscription_canceled" }))).toEqual({ refused: "license_invalid" });
    expect(await ask(reply(402, { error: "legal_api_not_entitled", reason: "license_invalid" }))).toEqual({ refused: "license_invalid" });
    expect(await ask(reply(402, { reason: "raison inconnue" }))).toEqual({ refused: "license_invalid" });
    expect(await ask(reply(429, { error: "rate_limited" }))).toEqual({ refused: "rate_limited" });
    expect(await ask(reply(503, { error: "legal_api_not_configured" }))).toEqual({ refused: "portal_unreachable" });
  });

  it("refuses a malformed, expired or too long-lived token, and never throws on a network failure", async () => {
    expect(await ask(reply(200, { token: "pas-un-jeton", expiresAt: NOW_SEC + 900 }))).toEqual({ refused: "portal_unreachable" });
    expect(await ask(reply(200, { token: TOKEN, expiresAt: NOW_SEC - 1 }))).toEqual({ refused: "portal_unreachable" });
    expect(await ask(reply(200, { token: TOKEN, expiresAt: NOW_SEC + 3600 }))).toEqual({ refused: "portal_unreachable" });
    expect(await ask(reply(200, "pas du json"))).toEqual({ refused: "portal_unreachable" });
    const down = vi.fn(() => Promise.reject(new Error(`ECONNREFUSED ${KEY}`))) as unknown as typeof fetch;
    expect(await ask(down)).toEqual({ refused: "portal_unreachable" });
  });
});

describe("attachLegalApiTokenBridge", () => {
  function child() {
    let listener: (m: unknown) => void = () => undefined;
    const sent: unknown[] = [];
    return {
      sent,
      emit: (m: unknown) => listener(m),
      on: (_e: "message", l: (m: unknown) => void) => {
        listener = l;
      },
      send: (m: unknown) => {
        sent.push(m);
        return true;
      },
      connected: true,
    };
  }
  const settle = () => new Promise<void>((r) => setImmediate(r));

  it("answers a request with the token, on the same id", async () => {
    const c = child();
    const obtain = vi.fn((): Promise<TokenOutcome> => Promise.resolve({ token: TOKEN, expiresAt: 42 }));
    attachLegalApiTokenBridge(c, obtain);
    expect(obtain).not.toHaveBeenCalled(); // rien n'est demandé au portail tant que le backend ne réclame rien
    c.emit({ type: TOKEN_REQUEST, id: 7 });
    await settle();
    expect(c.sent).toEqual([{ type: TOKEN_REPLY, id: 7, token: TOKEN, expiresAt: 42 }]);
  });

  it("calls the portal once for requests arriving together, and ignores malformed messages", async () => {
    const c = child();
    const obtain = vi.fn((): Promise<TokenOutcome> => Promise.resolve({ refused: "plan_free" }));
    attachLegalApiTokenBridge(c, obtain);
    c.emit({ type: TOKEN_REQUEST, id: 1 });
    c.emit({ type: TOKEN_REQUEST, id: 2 });
    c.emit({ type: TOKEN_REQUEST, id: "3" });
    c.emit({ type: "autre", id: 4 });
    c.emit("texte");
    c.emit(null);
    await settle();
    expect(obtain).toHaveBeenCalledTimes(1);
    expect(c.sent).toEqual([
      { type: TOKEN_REPLY, id: 1, refused: "plan_free" },
      { type: TOKEN_REPLY, id: 2, refused: "plan_free" },
    ]);
  });

  it("a failure to obtain becomes a refusal, and nothing is sent to a stopped backend", async () => {
    const c = child();
    attachLegalApiTokenBridge(c, () => Promise.reject(new Error("panne")));
    c.emit({ type: TOKEN_REQUEST, id: 1 });
    await settle();
    expect(c.sent).toEqual([{ type: TOKEN_REPLY, id: 1, refused: "portal_unreachable" }]);
    c.connected = false;
    c.emit({ type: TOKEN_REQUEST, id: 2 });
    await settle();
    expect(c.sent).toHaveLength(1);
  });
});

describe("attachLegalApiTokenBridge — plafond d'appels au portail", () => {
  it("a backend asking in a loop makes one portal call per interval; the last answer is replayed meanwhile", async () => {
    let listener: (m: unknown) => void = () => undefined;
    const sent: Array<Record<string, unknown>> = [];
    const c = { on: (_e: "message", l: (m: unknown) => void) => void (listener = l), send: (m: unknown) => sent.push(m as Record<string, unknown>) > 0, connected: true };
    let now = 1_000_000;
    const obtain = vi.fn((): Promise<TokenOutcome> => Promise.resolve({ token: TOKEN, expiresAt: 42 }));
    attachLegalApiTokenBridge(c, obtain, { minIntervalMs: 20_000, now: () => now });
    const settle = () => new Promise<void>((r) => setImmediate(r));
    for (let id = 1; id <= 50; id++) {
      listener({ type: TOKEN_REQUEST, id });
      await settle();
      now += 100;
    }
    expect(obtain).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(50);
    expect(sent.every((m) => m.token === TOKEN)).toBe(true);
    now += 20_000;
    listener({ type: TOKEN_REQUEST, id: 51 });
    await settle();
    expect(obtain).toHaveBeenCalledTimes(2);
  });
});

describe("legalApiTokenEnv", () => {
  const env = { PATH: "/usr/bin", PRAXIA_LEGAL_API_TOKEN: "jeton-en-clair", PRAXIA_LEGAL_API_TOKEN_FILE: "/tmp/jeton" };

  it("packaged app: plain-text token variables are removed and the IPC source is forced", () => {
    expect(legalApiTokenEnv(env, true)).toEqual({ PATH: "/usr/bin", PRAXIA_LEGAL_API_TOKEN_SOURCE: "ipc" });
  });

  it("development: the environment is left as it is", () => {
    expect(legalApiTokenEnv(env, false)).toBe(env);
  });
});
