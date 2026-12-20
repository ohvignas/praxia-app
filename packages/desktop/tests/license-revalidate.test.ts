import { describe, expect, it, vi } from "vitest";

import { revalidateLicense } from "../electron/license-revalidate";

const PORTAL = "https://portal.test";
const KEY = "lic_secret_payload.signature";
const DEVICE = "device-mac-1";

interface FakeResponseInit {
  status: number;
  body?: unknown;
}

function fakeResponse(init: FakeResponseInit) {
  return {
    ok: init.status >= 200 && init.status < 300,
    status: init.status,
    json: async () => init.body ?? {},
  };
}

function call(fetchImpl: typeof fetch) {
  return revalidateLicense({
    baseUrl: PORTAL,
    licenseKey: KEY,
    deviceId: DEVICE,
    fetchImpl,
  });
}

describe("revalidateLicense", () => {
  it("POST /api/license/validate 200 valid:true → ok (rafraîchit le siège)", async () => {
    const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
      expect(String(url)).toBe(`${PORTAL}/api/license/validate`);
      expect(init?.method).toBe("POST");
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body).toEqual({ key: KEY, deviceId: DEVICE });
      return fakeResponse({
        status: 200,
        body: { valid: true, status: "active", seat: 1, updatesAllowed: true, tier: "standard" },
      });
    });

    const result = await call(fetchImpl as unknown as typeof fetch);
    expect(result).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("200 valid:true status canceled/past_due → ok (accès conservé, pas une révocation)", async () => {
    for (const status of ["canceled", "past_due"] as const) {
      const fetchImpl = vi.fn(async () =>
        fakeResponse({
          status: 200,
          body: { valid: true, status, seat: 1, updatesAllowed: false, tier: "standard" },
        }),
      );
      await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({ ok: true });
    }
  });

  it("200 valid:false status:revoked → revoked", async () => {
    const fetchImpl = vi.fn(async () =>
      fakeResponse({
        status: 200,
        body: { valid: false, status: "revoked", seat: 1, updatesAllowed: false, tier: "standard" },
      }),
    );
    await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "revoked",
    });
  });

  it("200 valid:false status:seat_in_use → seat_in_use", async () => {
    const fetchImpl = vi.fn(async () =>
      fakeResponse({
        status: 200,
        body: { valid: false, status: "seat_in_use", updatesAllowed: false, tier: "standard" },
      }),
    );
    await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "seat_in_use",
    });
  });

  it("200 valid:false status:invalid|unknown → network (statut non explicite, cache conservé)", async () => {
    for (const status of ["invalid", "unknown"] as const) {
      const fetchImpl = vi.fn(async () =>
        fakeResponse({
          status: 200,
          body: { valid: false, status, updatesAllowed: false, tier: "standard" },
        }),
      );
      await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({
        ok: false,
        error: "network",
      });
    }
  });

  it("200 { valid:false, status:'maintenance' } → network", async () => {
    const fetchImpl = vi.fn(async () =>
      fakeResponse({ status: 200, body: { valid: false, status: "maintenance" } }),
    );
    await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "network",
    });
  });

  it("200 { status:'revoked' } → revoked", async () => {
    const fetchImpl = vi.fn(async () => fakeResponse({ status: 200, body: { status: "revoked" } }));
    await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "revoked",
    });
  });

  it("403 avec corps portail status:revoked → revoked", async () => {
    const fetchImpl = vi.fn(async () => fakeResponse({ status: 403, body: { status: "revoked" } }));
    await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "revoked",
    });
  });

  it("403 sans corps portail → network, cache conservé", async () => {
    const fetchImpl = vi.fn(async () => fakeResponse({ status: 403, body: { error: "forbidden" } }));
    await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "network",
    });
  });

  it("HTTP 401 sans corps portail → network", async () => {
    const fetchImpl = vi.fn(async () => fakeResponse({ status: 401, body: { error: "unauthorized" } }));
    await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "network",
    });
  });

  it("portail muet → network après timeout", async () => {
    const controller = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const fetchImpl = vi.fn(
      (_url: string | URL, init?: RequestInit) =>
        new Promise<never>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("TimeoutError")));
        }),
    );
    const pending = call(fetchImpl as unknown as typeof fetch);
    expect(timeoutSpy).toHaveBeenCalledWith(15_000);
    controller.abort();
    await expect(pending).resolves.toEqual({ ok: false, error: "network" });
    timeoutSpy.mockRestore();
  });

  it("HTTP 503 (portail indisponible) → network", async () => {
    const fetchImpl = vi.fn(async () =>
      fakeResponse({ status: 503, body: { error: "licensing_not_configured" } }),
    );
    await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "network",
    });
  });

  it("fetch rejette (réseau coupé) → network, sans throw", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    await expect(call(fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "network",
    });
  });

  it("ne journalise jamais licenseKey (stdout/stderr)", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    await call(fetchImpl as unknown as typeof fetch);
    const dumped = [...log.mock.calls, ...warn.mock.calls, ...error.mock.calls, ...info.mock.calls]
      .flat()
      .map((arg) => String(arg))
      .join("\n");
    expect(dumped).not.toContain(KEY);
    log.mockRestore();
    warn.mockRestore();
    error.mockRestore();
    info.mockRestore();
  });
});
