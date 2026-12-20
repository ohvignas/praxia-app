import * as http from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { probeOwnBackend } from "../electron/backend-health";

const servers: http.Server[] = [];

afterEach(async () => {
  await Promise.all(servers.map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
  servers.length = 0;
});

async function startServer(handler: http.RequestListener): Promise<number> {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  return address.port;
}

function fakeBackend(expectedToken: string): http.RequestListener {
  return (req, res) => {
    if (req.url === "/health") {
      res.writeHead(200).end("{}");
      return;
    }
    res.writeHead(req.headers.authorization === `Bearer ${expectedToken}` ? 200 : 401).end("{}");
  };
}

describe("probeOwnBackend", () => {
  it("reconnaît notre backend (health 200 + jeton accepté)", async () => {
    const port = await startServer(fakeBackend("tok-ours"));
    await expect(probeOwnBackend({ port, token: "tok-ours" })).resolves.toBe("ours");
  });

  it("détecte un AUTRE serveur sur le port (health 200 mais jeton refusé)", async () => {
    const port = await startServer(fakeBackend("tok-autre"));
    await expect(probeOwnBackend({ port, token: "tok-ours" })).resolves.toBe("foreign");
  });

  it("détecte une autre application (health 200 mais route inconnue)", async () => {
    const port = await startServer((req, res) => res.writeHead(req.url === "/health" ? 200 : 404).end());
    await expect(probeOwnBackend({ port, token: "tok-ours" })).resolves.toBe("foreign");
  });

  it("down quand /health ne répond pas 200", async () => {
    const port = await startServer((_req, res) => res.writeHead(503).end());
    await expect(probeOwnBackend({ port, token: "tok-ours" })).resolves.toBe("down");
  });

  it("down quand rien n'écoute", async () => {
    const port = await startServer((_req, res) => res.end());
    const server = servers.pop();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    await expect(probeOwnBackend({ port, token: "tok-ours" })).resolves.toBe("down");
  });
});
