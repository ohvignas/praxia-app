import { describe, expect, it, vi } from "vitest";

import { loginAndFetchLicense } from "../electron/account-login";

const PORTAL = "https://portal.test";

interface FakeResponseInit {
  status: number;
  body?: unknown;
  setCookie?: string | null;
  /** Plusieurs en-têtes Set-Cookie (API getSetCookie d'undici/Node fetch). */
  setCookies?: string[];
}

function fakeResponse(init: FakeResponseInit) {
  const cookies = init.setCookies ?? (init.setCookie ? [init.setCookie] : []);
  return {
    ok: init.status >= 200 && init.status < 300,
    status: init.status,
    json: async () => init.body ?? {},
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "set-cookie" ? (cookies.length ? cookies.join(", ") : null) : null,
      getSetCookie: () => cookies,
    },
  };
}

describe("loginAndFetchLicense", () => {
  it("login 200 + licence 200 → ok + licenseKey, en rejouant le cookie de session", async () => {
    const fetchImpl = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u === `${PORTAL}/api/auth/login`) {
        return fakeResponse({
          status: 200,
          body: { ok: true },
          setCookie: "praxia_portal_session=abc123; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=14400",
        });
      }
      if (u === `${PORTAL}/api/account/license`) {
        return fakeResponse({ status: 200, body: { licenseKey: "lic_xyz", seat: 2 } });
      }
      throw new Error(`unexpected url: ${u}`);
    });

    const result = await loginAndFetchLicense({
      portalUrl: PORTAL,
      email: "a@b.fr",
      password: "secret",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ ok: true, licenseKey: "lic_xyz" });
    // Le cookie de session du login DOIT être rejoué sur la requête licence.
    const licenseCall = fetchImpl.mock.calls.find(([u]) => String(u).endsWith("/api/account/license"));
    expect(licenseCall).toBeDefined();
    const headers = (licenseCall?.[1] as { headers?: Record<string, string> } | undefined)?.headers;
    expect(headers?.cookie).toBe("praxia_portal_session=abc123");
  });

  it("extrait le cookie de session même quand il n'est PAS le premier Set-Cookie", async () => {
    const fetchImpl = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u === `${PORTAL}/api/auth/login`) {
        return fakeResponse({
          status: 200,
          body: { ok: true },
          // Le cookie de session arrive en deuxième position.
          setCookies: [
            "praxia_csrf=tok987; Path=/; SameSite=Lax",
            "praxia_portal_session=sess456; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=14400",
          ],
        });
      }
      if (u === `${PORTAL}/api/account/license`) {
        return fakeResponse({ status: 200, body: { licenseKey: "lic_xyz", seat: 2 } });
      }
      throw new Error(`unexpected url: ${u}`);
    });

    const result = await loginAndFetchLicense({
      portalUrl: PORTAL,
      email: "a@b.fr",
      password: "secret",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ ok: true, licenseKey: "lic_xyz" });
    const licenseCall = fetchImpl.mock.calls.find(([u]) => String(u).endsWith("/api/account/license"));
    const headers = (licenseCall?.[1] as { headers?: Record<string, string> } | undefined)?.headers;
    expect(headers?.cookie).toBe("praxia_portal_session=sess456");
  });

  it("transmet email/password (+ totpCode si fourni) au POST login", async () => {
    const fetchImpl = vi.fn(async (url: string | URL) => {
      if (String(url).endsWith("/api/auth/login")) {
        return fakeResponse({ status: 401, body: { error: "invalid_credentials" } });
      }
      throw new Error("unexpected");
    });
    await loginAndFetchLicense({
      portalUrl: PORTAL,
      email: "a@b.fr",
      password: "secret",
      totpCode: "123456",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const body = JSON.parse(String((fetchImpl.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(body).toEqual({ email: "a@b.fr", password: "secret", totpCode: "123456" });
  });

  it("login 401 invalid_credentials → invalid_credentials", async () => {
    const fetchImpl = vi.fn(async () => fakeResponse({ status: 401, body: { error: "invalid_credentials" } }));
    const result = await loginAndFetchLicense({
      portalUrl: PORTAL,
      email: "a@b.fr",
      password: "wrong",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: false, error: "invalid_credentials" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("login 401 {error:'totp_required'} → totp_required", async () => {
    const fetchImpl = vi.fn(async () => fakeResponse({ status: 401, body: { error: "totp_required" } }));
    const result = await loginAndFetchLicense({
      portalUrl: PORTAL,
      email: "a@b.fr",
      password: "secret",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: false, error: "totp_required" });
  });

  it("licence 404 → no_license", async () => {
    const fetchImpl = vi.fn(async (url: string | URL) => {
      if (String(url).endsWith("/api/auth/login")) {
        return fakeResponse({ status: 200, body: { ok: true }, setCookie: "praxia_portal_session=abc; Path=/" });
      }
      return fakeResponse({ status: 404, body: { error: "no_license" } });
    });
    const result = await loginAndFetchLicense({
      portalUrl: PORTAL,
      email: "a@b.fr",
      password: "secret",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: false, error: "no_license" });
  });

  it("licence 500 → unknown", async () => {
    const fetchImpl = vi.fn(async (url: string | URL) => {
      if (String(url).endsWith("/api/auth/login")) {
        return fakeResponse({ status: 200, body: { ok: true }, setCookie: "praxia_portal_session=abc; Path=/" });
      }
      return fakeResponse({ status: 500, body: {} });
    });
    const result = await loginAndFetchLicense({
      portalUrl: PORTAL,
      email: "a@b.fr",
      password: "secret",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: false, error: "unknown" });
  });

  it("fetch rejette (réseau coupé) → network", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const result = await loginAndFetchLicense({
      portalUrl: PORTAL,
      email: "a@b.fr",
      password: "secret",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: false, error: "network" });
  });
});
