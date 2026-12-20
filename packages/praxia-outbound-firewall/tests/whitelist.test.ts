import { describe, expect, it } from "vitest";

import {
  DEFAULT_WHITELIST,
  LEGAL_API_HOST,
  extractHost,
  isHostWhitelisted,
  isLoopback,
} from "../src/whitelist.js";

describe("DEFAULT_WHITELIST", () => {
  it("contains exactly the §14.5 design-doc domains", () => {
    // Sanity : pas de doublon, tous lowercased
    const set = new Set(DEFAULT_WHITELIST.map((d) => d.toLowerCase()));
    expect(set.size).toBe(DEFAULT_WHITELIST.length);
    // Spot-check les piliers du système
    expect(set.has("api.bubble.io")).toBe(true);
    expect(set.has("api.perplexity.ai")).toBe(true);
    expect(set.has("html.duckduckgo.com")).toBe(true);
    expect(set.has("legifrance.gouv.fr")).toBe(true);
    expect(set.has("registry.ollama.ai")).toBe(true);
    expect(set.has("huggingface.co")).toBe(true);
  });
});

describe("isHostWhitelisted", () => {
  it("accepts an exact whitelisted host", () => {
    expect(isHostWhitelisted("api.bubble.io", DEFAULT_WHITELIST)).toBe(true);
  });

  it("is case-insensitive on the input host", () => {
    expect(isHostWhitelisted("API.BUBBLE.IO", DEFAULT_WHITELIST)).toBe(true);
  });

  it("accepts the legal API host only: our own domain, exact match", () => {
    expect(LEGAL_API_HOST).toBe("legal-api.praxia.illith.com");
    expect(isHostWhitelisted("legal-api.praxia.illith.com", DEFAULT_WHITELIST)).toBe(true);
    expect(isHostWhitelisted("praxia.illith.com", DEFAULT_WHITELIST)).toBe(false);
    expect(isHostWhitelisted("illith.com", DEFAULT_WHITELIST)).toBe(false);
    expect(isHostWhitelisted("evil.legal-api.praxia.illith.com", DEFAULT_WHITELIST)).toBe(false);
    expect(isHostWhitelisted("legal-api.praxia.illith.com.evil.com", DEFAULT_WHITELIST)).toBe(false);
  });

  it("no longer accepts the former Fly host, nor any fly.dev name", () => {
    expect(isHostWhitelisted("legal-api-exemple.fly.dev", DEFAULT_WHITELIST)).toBe(false);
    expect(isHostWhitelisted("fly.dev", DEFAULT_WHITELIST)).toBe(false);
    expect(isHostWhitelisted("evil.fly.dev", DEFAULT_WHITELIST)).toBe(false);
    expect(DEFAULT_WHITELIST.some((h) => h.endsWith("fly.dev"))).toBe(false);
  });

  it("accepts the DuckDuckGo HTML search host", () => {
    expect(isHostWhitelisted("html.duckduckgo.com", DEFAULT_WHITELIST)).toBe(true);
  });

  it("rejects un-whitelisted hosts", () => {
    expect(isHostWhitelisted("evil.com", DEFAULT_WHITELIST)).toBe(false);
    expect(isHostWhitelisted("attacker.bubble.io.evil.com", DEFAULT_WHITELIST)).toBe(false);
  });

  it("does NOT auto-match subdomains (no implicit wildcard)", () => {
    // `bubble.io` n'est pas dans la whitelist par défaut, seul `api.bubble.io` y est.
    expect(isHostWhitelisted("bubble.io", DEFAULT_WHITELIST)).toBe(false);
    expect(isHostWhitelisted("foo.api.bubble.io", DEFAULT_WHITELIST)).toBe(false);
  });

  it("accepts a custom whitelist", () => {
    expect(isHostWhitelisted("internal.cabinet.local", ["internal.cabinet.local"])).toBe(true);
  });
});

describe("isLoopback", () => {
  it("matches localhost", () => {
    expect(isLoopback("localhost")).toBe(true);
    expect(isLoopback("LOCALHOST")).toBe(true);
  });

  it("matches 127.x.x.x", () => {
    expect(isLoopback("127.0.0.1")).toBe(true);
    expect(isLoopback("127.0.0.2")).toBe(true);
  });

  it("matches IPv6 loopback", () => {
    expect(isLoopback("::1")).toBe(true);
  });

  it("rejects non-loopback", () => {
    expect(isLoopback("8.8.8.8")).toBe(false);
    expect(isLoopback("evil.com")).toBe(false);
  });
});

describe("extractHost", () => {
  it("extracts hostname from a full URL", () => {
    expect(extractHost("https://api.bubble.io/v1/foo")).toBe("api.bubble.io");
    expect(extractHost("http://localhost:11434/api/generate")).toBe("localhost");
  });

  it("handles host:port forms", () => {
    expect(extractHost("api.bubble.io:443")).toBe("api.bubble.io");
  });

  it("returns the input lower-cased for bare hosts", () => {
    expect(extractHost("API.bubble.io")).toBe("api.bubble.io");
  });

  it("returns null for malformed URLs", () => {
    expect(extractHost("ht!tp://[broken[]")).toBeNull();
  });
});
