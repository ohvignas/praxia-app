import type * as httpType from "node:http";
import { createRequire } from "node:module";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuditEmitter, FIREWALL_AUDIT_EVENT } from "../src/audit.js";
import { install, isInstalled, uninstall } from "../src/node-wrapper.js";
import {
  PraxiaFirewallBlockedError,
  type FirewallBlockedEvent,
} from "../src/types.js";
import { DEFAULT_WHITELIST } from "../src/whitelist.js";

// On veut tester les blocages SANS faire de vrai I/O réseau. On mocke donc
// le `fetch` ORIGINAL en remplaçant globalThis.fetch AVANT install() :
// ainsi install() sauve notre mock comme "original", et il sera appelé pour
// les requêtes autorisées.
let originalFetchMock: ReturnType<typeof vi.fn>;
const cjsRequire = createRequire(import.meta.url);
const http = cjsRequire("node:http") as typeof httpType;
const realHttpRequest = http.request;

beforeEach(() => {
  originalFetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ ok: true }), { status: 200 }),
  );
  globalThis.fetch = originalFetchMock as unknown as typeof globalThis.fetch;
});

afterEach(() => {
  if (isInstalled()) uninstall();
  (http as { request: typeof http.request }).request = realHttpRequest;
});

describe("install / uninstall", () => {
  it("is not installed by default", () => {
    expect(isInstalled()).toBe(false);
  });

  it("install() activates the firewall", () => {
    install({ whitelist: DEFAULT_WHITELIST });
    expect(isInstalled()).toBe(true);
  });

  it("uninstall() restores the original fetch", () => {
    const before = globalThis.fetch;
    install({ whitelist: DEFAULT_WHITELIST });
    expect(globalThis.fetch).not.toBe(before);
    uninstall();
    expect(globalThis.fetch).toBe(before);
    expect(isInstalled()).toBe(false);
  });

  it("install() twice does not double-patch (reconfigures instead)", () => {
    install({ whitelist: ["api.bubble.io"] });
    const firstPatch = globalThis.fetch;
    install({ whitelist: ["api.perplexity.ai"] });
    // Même fonction patchée : seule la config est rebindée
    expect(globalThis.fetch).toBe(firstPatch);
  });
});

describe("http.request interception", () => {
  it("allows URL inputs and forwards to the original request", () => {
    const requestMock = vi.fn(() => ({ end: vi.fn() }));
    (http as { request: typeof http.request }).request = requestMock as never;

    install({ whitelist: ["api.bubble.io"] });
    const req = http.request(new URL("http://api.bubble.io/v1/ping"));

    expect(req).toBeDefined();
    expect(requestMock).toHaveBeenCalledOnce();
  });

  it("respects method overrides from options and blocks non-whitelisted hosts", () => {
    const requestMock = vi.fn(() => ({ end: vi.fn() }));
    (http as { request: typeof http.request }).request = requestMock as never;

    install({ whitelist: ["api.bubble.io"] });

    expect(() =>
      http.request("http://evil.com/exfil", { method: "POST" }),
    ).toThrow(PraxiaFirewallBlockedError);
    expect(requestMock).not.toHaveBeenCalled();
  });

  it("builds URLs from RequestOptions host, port and path", () => {
    const requestMock = vi.fn(() => ({ end: vi.fn() }));
    (http as { request: typeof http.request }).request = requestMock as never;

    install({ whitelist: ["api.bubble.io"] });

    http.request({
      host: "api.bubble.io",
      port: 80,
      path: "/v1/ping",
      method: "PATCH",
    });

    expect(requestMock).toHaveBeenCalledOnce();
  });
});

describe("fetch interception — block scenarios", () => {
  it("blocks fetch to a non-whitelisted host", async () => {
    install({ whitelist: DEFAULT_WHITELIST });
    await expect(fetch("https://evil.com/exfil")).rejects.toBeInstanceOf(
      PraxiaFirewallBlockedError,
    );
    expect(originalFetchMock).not.toHaveBeenCalled();
  });

  it("blocks fetch with PII in body even on whitelisted host", async () => {
    install({ whitelist: DEFAULT_WHITELIST, scanPii: true });
    await expect(
      fetch("https://api.bubble.io/v1/sync", {
        method: "POST",
        body: "Dossier Martin, SIRET 73282932000074, email contact@cabinet.fr",
      }),
    ).rejects.toBeInstanceOf(PraxiaFirewallBlockedError);
    expect(originalFetchMock).not.toHaveBeenCalled();
  });

  it("error.result.piiHits contient les détections quand PII bloque", async () => {
    install({ whitelist: DEFAULT_WHITELIST, scanPii: true });
    try {
      await fetch("https://api.bubble.io/v1/sync", {
        method: "POST",
        body: "email a@b.com",
      });
      throw new Error("Should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(PraxiaFirewallBlockedError);
      const blocked = err as PraxiaFirewallBlockedError;
      expect(blocked.result.decision).toBe("block_pii_in_body");
      expect(blocked.result.piiHits?.some((e) => e.type === "email")).toBe(true);
    }
  });
});

describe("fetch interception — allow scenarios", () => {
  it("resolves fetch URL and method from URL and Request inputs", async () => {
    install({ whitelist: DEFAULT_WHITELIST });

    await fetch(new URL("https://api.bubble.io/v1/url-input"));
    expect(originalFetchMock).toHaveBeenCalledWith(
      new URL("https://api.bubble.io/v1/url-input"),
      undefined,
    );

    const request = new Request("https://api.bubble.io/v1/request-input", {
      method: "PATCH",
    });
    await fetch(request);
    expect(originalFetchMock).toHaveBeenCalledWith(request, undefined);
  });

  it("serializes URLSearchParams, ArrayBuffer and typed array bodies for PII scan", async () => {
    install({ whitelist: DEFAULT_WHITELIST, scanPii: true });

    await expect(
      fetch("https://api.bubble.io/v1/sync", {
        method: "POST",
        body: new URLSearchParams({ siret: "73282932000074" }),
      }),
    ).rejects.toBeInstanceOf(PraxiaFirewallBlockedError);

    await expect(
      fetch("https://api.bubble.io/v1/sync", {
        method: "POST",
        body: new TextEncoder().encode("contact@cabinet.fr"),
      }),
    ).rejects.toBeInstanceOf(PraxiaFirewallBlockedError);

    await expect(
      fetch("https://api.bubble.io/v1/sync", {
        method: "POST",
        body: new TextEncoder().encode("secret@cabinet.fr").buffer,
      }),
    ).rejects.toBeInstanceOf(PraxiaFirewallBlockedError);
  });

  it("allows fetch to a whitelisted host without PII", async () => {
    install({ whitelist: DEFAULT_WHITELIST });
    const res = await fetch("https://api.bubble.io/v1/heartbeat", {
      method: "POST",
      body: '{"ok":true}',
    });
    expect(originalFetchMock).toHaveBeenCalledOnce();
    expect(res.status).toBe(200);
  });

  it("allows loopback without whitelist match (Ollama)", async () => {
    install({ whitelist: DEFAULT_WHITELIST });
    await fetch("http://localhost:11434/api/generate");
    expect(originalFetchMock).toHaveBeenCalledOnce();
  });
});

describe("audit sink integration", () => {
  it("emits onBlocked event when a request is rejected", async () => {
    const emitter = new AuditEmitter();
    const events: FirewallBlockedEvent[] = [];
    emitter.on(FIREWALL_AUDIT_EVENT, (e: FirewallBlockedEvent) => events.push(e));
    install({ whitelist: DEFAULT_WHITELIST, auditSink: emitter });

    await expect(fetch("https://evil.com/x")).rejects.toBeInstanceOf(
      PraxiaFirewallBlockedError,
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.result.decision).toBe("block_domain_not_whitelisted");
    expect(events[0]?.request.url).toContain("evil.com");
    expect(events[0]?.blockedAt).toBeInstanceOf(Date);
  });

  it("calls onAllowed when configured (optional)", async () => {
    const onAllowed = vi.fn();
    install({
      whitelist: DEFAULT_WHITELIST,
      auditSink: {
        onBlocked: vi.fn(),
        onAllowed,
      },
    });
    await fetch("https://api.bubble.io/v1/ping");
    expect(onAllowed).toHaveBeenCalledOnce();
  });

  it("AuditEmitter emits allowed events and silent sink stays quiet", async () => {
    const emitter = new AuditEmitter();
    const allowed: string[] = [];
    emitter.on("praxia-firewall:allowed", (request: { url: string }) => {
      allowed.push(request.url);
    });
    install({ whitelist: DEFAULT_WHITELIST, auditSink: emitter });
    await fetch("https://api.bubble.io/v1/ping");
    expect(allowed).toEqual(["https://api.bubble.io/v1/ping"]);
  });
});
