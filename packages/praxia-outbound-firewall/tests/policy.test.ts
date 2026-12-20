import { describe, expect, it } from "vitest";

import { decide } from "../src/policy.js";
import type { FirewallConfig } from "../src/types.js";
import { DEFAULT_WHITELIST } from "../src/whitelist.js";

const baseConfig: FirewallConfig = {
  whitelist: DEFAULT_WHITELIST,
  scanPii: true,
};

describe("decide — whitelist", () => {
  it("allows whitelisted host with empty body", () => {
    const r = decide({ url: "https://api.bubble.io/v1/foo", method: "POST" }, baseConfig);
    expect(r.decision).toBe("allow");
    expect(r.reason).toContain("whitelist ok");
  });

  it("blocks non-whitelisted host", () => {
    const r = decide({ url: "https://evil.com/exfil" }, baseConfig);
    expect(r.decision).toBe("block_domain_not_whitelisted");
    expect(r.reason).toContain("evil.com");
  });

  it("blocks subdomain that isn't explicitly whitelisted", () => {
    const r = decide({ url: "https://foo.bubble.io/" }, baseConfig);
    expect(r.decision).toBe("block_domain_not_whitelisted");
  });

  it("blocks an URL with a malformed host", () => {
    const r = decide({ url: "not-an-url" }, baseConfig);
    // "not-an-url" passes extractHost as a plain host → not in whitelist
    expect(r.decision).toBe("block_domain_not_whitelisted");
  });
});

describe("decide — serveur juridique", () => {
  it("laisse sortir une requête vers le nouvel hôte du serveur juridique", () => {
    const r = decide({ url: "https://legal-api.praxia.illith.com/v1/search", method: "POST", body: "préavis de démission" }, baseConfig);
    expect(r.decision).toBe("allow");
  });

  it("refuse désormais toute requête vers l'ancien hôte Fly", () => {
    for (const url of [
      "https://legal-api-exemple.fly.dev/v1/search",
      "https://legal-api-exemple.fly.dev/health",
      "https://PRAXIA-LEGAL-API.FLY.DEV/v1/search",
      "https://legal-api-exemple.fly.dev:443/v1/document/x",
    ]) {
      const r = decide({ url, method: "POST", body: "préavis de démission" }, baseConfig);
      expect(r.decision).toBe("block_domain_not_whitelisted");
    }
  });

  it("refuse un hôte qui imite le nouveau", () => {
    for (const url of ["https://legal-api.praxia.illith.com.evil.com/v1/search", "https://x.legal-api.praxia.illith.com/v1/search", "https://legal-api.praxia.illith.com@evil.com/v1/search"]) {
      expect(decide({ url, method: "POST" }, baseConfig).decision).toBe("block_domain_not_whitelisted");
    }
  });
});

describe("decide — loopback bypass", () => {
  it("allows localhost without whitelist match (Ollama, internal services)", () => {
    const r = decide({ url: "http://localhost:11434/api/generate" }, baseConfig);
    expect(r.decision).toBe("allow");
    expect(r.reason).toContain("loopback");
  });

  it("allows 127.0.0.1", () => {
    const r = decide({ url: "http://127.0.0.1:3000/health" }, baseConfig);
    expect(r.decision).toBe("allow");
  });

  it("blocks loopback when allowLoopback=false", () => {
    const r = decide(
      { url: "http://localhost:8080/" },
      { ...baseConfig, allowLoopback: false },
    );
    expect(r.decision).toBe("block_domain_not_whitelisted");
  });
});

describe("decide — PII scan", () => {
  it("blocks whitelisted host if body contains PII", () => {
    const r = decide(
      {
        url: "https://api.bubble.io/v1/sync",
        method: "POST",
        body: 'Dossier Martin, SIRET 73282932000074, email contact@cabinet.fr',
      },
      baseConfig,
    );
    expect(r.decision).toBe("block_pii_in_body");
    expect(r.piiHits?.length).toBeGreaterThan(0);
    expect(r.reason).toMatch(/PII détectée/);
  });

  it("allows whitelisted host if body has no PII", () => {
    const r = decide(
      {
        url: "https://api.bubble.io/v1/heartbeat",
        method: "POST",
        body: '{"event":"alive","build":"0.1.0"}',
      },
      baseConfig,
    );
    expect(r.decision).toBe("allow");
  });

  it("skips PII scan when scanPii=false", () => {
    const r = decide(
      {
        url: "https://api.bubble.io/v1/sync",
        body: "email contact@example.com",
      },
      { ...baseConfig, scanPii: false },
    );
    expect(r.decision).toBe("allow");
  });

  it("allows when body is undefined or whitespace", () => {
    const r1 = decide({ url: "https://api.bubble.io/v1/x", body: undefined }, baseConfig);
    const r2 = decide({ url: "https://api.bubble.io/v1/x", body: "   " }, baseConfig);
    expect(r1.decision).toBe("allow");
    expect(r2.decision).toBe("allow");
  });

  it("does NOT scan PII for loopback (Ollama may receive sensitive prompts)", () => {
    const r = decide(
      {
        url: "http://localhost:11434/api/generate",
        method: "POST",
        body: 'Dossier Martin, SIRET 73282932000074',
      },
      baseConfig,
    );
    expect(r.decision).toBe("allow");
  });
});

describe("decide — defensive", () => {
  it("treats empty whitelist as deny-all (still allowing loopback by default)", () => {
    const r1 = decide({ url: "https://api.bubble.io/" }, { whitelist: [] });
    expect(r1.decision).toBe("block_domain_not_whitelisted");
    const r2 = decide({ url: "http://localhost:3000/" }, { whitelist: [] });
    expect(r2.decision).toBe("allow");
  });
});
