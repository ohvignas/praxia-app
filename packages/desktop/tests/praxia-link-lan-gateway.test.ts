import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer, type Server as HttpServer } from "node:http";
import https from "node:https";

import { computeSpkiPin } from "../electron/praxia-link/cert-pin.js";
import {
  generateLanCert,
  loadOrCreateLanCert,
  startLanGateway,
  stopLanGateway,
} from "../electron/praxia-link/lan-gateway.js";

function listen(server: HttpServer): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve((server.address() as { port: number }).port);
    });
  });
}

function httpsGet(url: string): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    https
      .get(url, { rejectUnauthorized: false }, (res) => {
        let body = "";
        res.on("data", (chunk) => {
          body += chunk.toString();
        });
        res.on("end", () => {
          resolve({ statusCode: res.statusCode ?? 0, body });
        });
      })
      .on("error", reject);
  });
}

describe("praxia-link lan gateway", () => {
  let backend: HttpServer | undefined;
  let gatewayPort: number | undefined;
  let gatewayServer: https.Server | undefined;

  afterEach(async () => {
    if (gatewayServer) {
      await stopLanGateway(gatewayServer);
      gatewayServer = undefined;
    }
    if (backend) {
      await new Promise<void>((resolve, reject) => {
        backend!.close((error) => (error ? reject(error) : resolve()));
      });
      backend = undefined;
    }
  });

  it("generateLanCert returns a stable SPKI pin", () => {
    const cert = generateLanCert();
    expect(cert.certPem).toContain("BEGIN CERTIFICATE");
    expect(cert.keyPem).toContain("BEGIN PRIVATE KEY");
    expect(cert.spkiPin).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(cert.spkiPin).toBe(computeSpkiPin(cert.certPem));
  });

  it("loadOrCreateLanCert persists cert across calls", () => {
    const dir = mkdtempSync(join(tmpdir(), "pl-lan-cert-"));
    try {
      const first = loadOrCreateLanCert(dir);
      const second = loadOrCreateLanCert(dir);
      expect(second.certPem).toBe(first.certPem);
      expect(second.keyPem).toBe(first.keyPem);
      expect(second.spkiPin).toBe(first.spkiPin);
      expect(readFileSync(join(dir, "link", "tls", "cert.pem"), "utf8")).toBe(first.certPem);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("proxy forwards proxied + client-ip headers to backend", async () => {
    let proxiedHeader: string | undefined;
    let clientIpHeader: string | undefined;

    backend = createServer((req, res) => {
      proxiedHeader = req.headers["x-praxia-link-proxied"] as string | undefined;
      clientIpHeader = req.headers["x-praxia-link-client-ip"] as string | undefined;
      if (req.url === "/health" && req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const backendPort = await listen(backend);
    const gateway = await startLanGateway({
      bindAddress: "127.0.0.1",
      port: 0,
      backendPort,
    });
    gatewayServer = gateway.server;
    gatewayPort = (gateway.server.address() as { port: number }).port;

    await httpsGet(`https://127.0.0.1:${gatewayPort}/health`);

    expect(proxiedHeader).toBe("1");
    expect(clientIpHeader).toBeDefined();
  });

  it("proxy forwards GET /health to the mock backend", async () => {
    let receivedAuth: string | undefined;

    backend = createServer((req, res) => {
      receivedAuth = req.headers.authorization;
      if (req.url === "/health" && req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const backendPort = await listen(backend);
    const gateway = await startLanGateway({
      bindAddress: "127.0.0.1",
      port: 0,
      backendPort,
    });
    gatewayServer = gateway.server;
    gatewayPort = (gateway.server.address() as { port: number }).port;

    const response = await httpsGet(
      `https://127.0.0.1:${gatewayPort}/health`,
    );

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ ok: true });
    expect(receivedAuth).toBeUndefined();

    const authed = await new Promise<{ statusCode: number; body: string }>((resolve, reject) => {
      https
        .get(
          `https://127.0.0.1:${gatewayPort}/health`,
          {
            rejectUnauthorized: false,
            headers: { Authorization: "Bearer device-token" },
          },
          (res) => {
            let body = "";
            res.on("data", (chunk) => {
              body += chunk.toString();
            });
            res.on("end", () => {
              resolve({ statusCode: res.statusCode ?? 0, body });
            });
          },
        )
        .on("error", reject);
    });

    expect(authed.statusCode).toBe(200);
    expect(receivedAuth).toBe("Bearer device-token");
  });
});
