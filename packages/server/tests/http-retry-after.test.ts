import express from "express";
import cors from "cors";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_ALLOWED_ORIGINS } from "../src/cors-origins.js";
import { asyncRoute, corsOptions } from "../src/http-outcome.js";

/**
 * Réponse HTTP réelle, comme le renderer la reçoit : le délai d'un 429 doit être posé ET lisible depuis l'origine du
 * renderer (sans `Access-Control-Expose-Headers`, le navigateur cache `Retry-After` au client).
 */
let server: Server;
let baseUrl = "";

beforeAll(async () => {
  const app = express();
  app.use(cors(corsOptions(new Set(DEFAULT_ALLOWED_ORIGINS))));
  app.get(
    "/quota",
    asyncRoute(() =>
      Promise.resolve({
        status: 429,
        body: { error: { message: "Trop de demandes en peu de temps : réessayez dans 30 secondes.", type: "rate_limited" } },
        headers: { "Retry-After": "30" },
      }),
    ),
  );
  await new Promise<void>((r) => {
    server = app.listen(0, "127.0.0.1", () => r());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("429 vu par le renderer", () => {
  it("porte Retry-After et l'expose à l'origine du renderer", async () => {
    const res = await fetch(`${baseUrl}/quota`, { headers: { Origin: "http://localhost:5173" } });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("30");
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    const exposed = (res.headers.get("access-control-expose-headers") ?? "").split(",").map((h) => h.trim().toLowerCase());
    expect(exposed).toContain("retry-after");
    expect(exposed).toContain("x-resumable-stream-id");
    expect(exposed).toContain("content-disposition");
    const body = (await res.json()) as { error: { message: string } };
    expect(body.error.message).toBe("Trop de demandes en peu de temps : réessayez dans 30 secondes.");
  });
});
