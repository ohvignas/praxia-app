import express from "express";
import cors from "cors";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_ALLOWED_ORIGINS, isAllowedCorsOrigin } from "../src/cors-origins.js";

describe("isAllowedCorsOrigin", () => {
  it("accepts the packaged Electron renderer origin app://praxia", () => {
    expect(isAllowedCorsOrigin("app://praxia")).toBe(true);
  });

  it("rejects an unknown origin", () => {
    expect(isAllowedCorsOrigin("https://evil.example")).toBe(false);
  });

  it("still accepts file:// for packaged-app retrocompat", () => {
    expect(isAllowedCorsOrigin("file://")).toBe(true);
  });

  describe("en production", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("Origin 'null' et 'file://' refusés en production", () => {
      vi.stubEnv("NODE_ENV", "production");
      expect(isAllowedCorsOrigin("null")).toBe(false);
      expect(isAllowedCorsOrigin("file://")).toBe(false);
    });

    it("app://praxia reste autorisé en production", () => {
      vi.stubEnv("NODE_ENV", "production");
      expect(isAllowedCorsOrigin("app://praxia")).toBe(true);
    });

    it("preflight OPTIONS Origin app://praxia → Access-Control-Allow-Origin: app://praxia", async () => {
      vi.stubEnv("NODE_ENV", "production");
      const app = express();
      app.use(
        cors({
          origin(origin, cb) {
            if (isAllowedCorsOrigin(origin, DEFAULT_ALLOWED_ORIGINS)) cb(null, true);
            else cb(new Error("origin not allowed"));
          },
        }),
      );
      const server = app.listen(0, "127.0.0.1");
      try {
        await new Promise((r) => server.once("listening", r));
        const { port } = server.address() as AddressInfo;
        const res = await fetch(`http://127.0.0.1:${port}/x`, {
          method: "OPTIONS",
          headers: { Origin: "app://praxia", "Access-Control-Request-Method": "GET" },
        });
        expect(res.headers.get("access-control-allow-origin")).toBe("app://praxia");
      } finally {
        server.close();
      }
    });
  });

  it("PRAXIA_STRICT_CORS=1 (sans NODE_ENV=production) : null et file:// refusés, app://praxia accepté", () => {
    vi.stubEnv("PRAXIA_STRICT_CORS", "1");
    vi.stubEnv("NODE_ENV", "test");
    expect(isAllowedCorsOrigin("null")).toBe(false);
    expect(isAllowedCorsOrigin("file://")).toBe(false);
    expect(isAllowedCorsOrigin("app://praxia")).toBe(true);
    vi.unstubAllEnvs();
  });

  it("hors production, 'null' reste accepté (dev/test)", () => {
    expect(isAllowedCorsOrigin("null")).toBe(true);
  });
});
