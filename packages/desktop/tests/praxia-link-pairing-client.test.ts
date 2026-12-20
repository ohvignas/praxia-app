import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import https from "node:https";
import tls from "node:tls";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHmac } from "node:crypto";

import { generateLanCert, startLanGateway, stopLanGateway } from "../electron/praxia-link/lan-gateway.js";
import { formatLinkInvitation } from "../electron/praxia-link/config.js";
import { pairWithInvite } from "../electron/praxia-link/pairing-client.js";

function makeTestLicenseKey(sub: string, seat: number, email = "avocat@cabinet.fr"): string {
  const payload = { v: 1, email, sub, seat, iat: Math.floor(Date.now() / 1000) };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", "test-secret").update(encoded).digest("base64url");
  return `lic_${encoded}.${sig}`;
}

function listen(server: HttpServer): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve((server.address() as { port: number }).port);
    });
  });
}

describe("praxia-link pairing client", () => {
  let dir: string;
  let backend: HttpServer | undefined;
  let gatewayServer: https.Server | undefined;
  const hostKey = makeTestLicenseKey("sub_pair", 1);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pl-pair-"));
  });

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
    rmSync(dir, { recursive: true, force: true });
  });

  async function startMockPairBackend(options?: {
    certPinOverride?: string;
    hostUrls?: { lan?: string; tailscale?: string };
  }): Promise<{ hostUrl: string; spkiPin: string }> {
    const lanCert = generateLanCert();
    const certPin = options?.certPinOverride ?? lanCert.spkiPin;

    backend = createServer((req, res) => {
      if (req.url === "/v1/link/pair" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk.toString();
        });
        req.on("end", () => {
          res.writeHead(201, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              deviceToken: "a".repeat(43),
              status: "active",
              hostUrls: options?.hostUrls,
              certPin,
            }),
          );
        });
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
      certPem: lanCert.certPem,
      keyPem: lanCert.keyPem,
    });
    gatewayServer = gateway.server;
    const gatewayPort = (gateway.server.address() as { port: number }).port;
    return {
      hostUrl: `https://127.0.0.1:${gatewayPort}`,
      spkiPin: lanCert.spkiPin,
    };
  }

  it("invitation portant l'empreinte du certificat de l'hôte → appairage OK, empreinte épinglée", async () => {
    const { hostUrl, spkiPin } = await startMockPairBackend();

    const { config } = await pairWithInvite({
      hostUrl,
      inviteCode: formatLinkInvitation("AB12CD34", spkiPin),
      licenseKey: hostKey,
      deviceId: "device-pair-1",
      configDir: dir,
    });

    expect(config.hostUrls.lan).toBe(hostUrl);
    expect(config.hostUrls.tailscale).toBeUndefined();
    expect(config.certPin).toBe(spkiPin);
  });

  it("certificat B présenté alors que l'invitation porte A → refus et aucun octet envoyé au serveur", async () => {
    const certA = generateLanCert();
    const certB = generateLanCert();
    let receivedBytes = 0;
    let tcpConnections = 0;
    const rogue = tls.createServer({ cert: certB.certPem, key: certB.keyPem }, (socket) => {
      socket.on("data", (chunk: Buffer) => {
        receivedBytes += chunk.length;
        // Intermédiaire complet : il répond avec SA propre empreinte.
        const reply = JSON.stringify({ deviceToken: "a".repeat(43), status: "active", certPin: certB.spkiPin });
        socket.end(
          `HTTP/1.1 201 Created\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(reply)}\r\nconnection: close\r\n\r\n${reply}`,
        );
      });
      socket.on("error", () => {});
    });
    rogue.on("connection", () => {
      tcpConnections += 1;
    });
    rogue.on("tlsClientError", () => {});
    const port = await new Promise<number>((resolve) => {
      rogue.listen(0, "127.0.0.1", () => resolve((rogue.address() as { port: number }).port));
    });

    try {
      await expect(
        pairWithInvite({
          hostUrl: `https://127.0.0.1:${port}`,
          inviteCode: formatLinkInvitation("AB12CD34", certA.spkiPin),
          licenseKey: hostKey,
          deviceId: "device-pair-mitm",
          configDir: dir,
        }),
      ).rejects.toThrow("cert_pin_mismatch");
      // Laisse le temps à d'éventuels octets tardifs d'arriver côté serveur.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(tcpConnections).toBe(1);
      expect(receivedBytes).toBe(0);
    } finally {
      await new Promise<void>((resolve) => rogue.close(() => resolve()));
    }
  });

  it("invitation sans empreinte (ancien format) → refus sans aucune connexion", async () => {
    const { hostUrl } = await startMockPairBackend();
    let called = false;

    await expect(
      pairWithInvite({
        hostUrl,
        inviteCode: "AB12CD34",
        licenseKey: hostKey,
        deviceId: "device-pair-legacy",
        configDir: dir,
        pairRequest: async () => {
          called = true;
          throw new Error("ne doit pas être appelé");
        },
      }),
    ).rejects.toThrow("invite_missing_fingerprint");
    expect(called).toBe(false);
  });

  it("serveur qui renvoie un certPin différent de l'empreinte réelle → refus", async () => {
    const { hostUrl, spkiPin } = await startMockPairBackend({
      certPinOverride: "wrong-pin-value-xxxxxxxxxxxxxxxxxxxxxxxxxxx",
    });

    await expect(
      pairWithInvite({
        hostUrl,
        inviteCode: formatLinkInvitation("AB12CD34", spkiPin),
        licenseKey: hostKey,
        deviceId: "device-pair-2",
        configDir: dir,
      }),
    ).rejects.toThrow("cert_pin_mismatch");
  });

  it("pairWithInvite preserves server hostUrls.lan when provided", async () => {
    const serverLanUrl = "https://192.168.1.50:8443";
    const { hostUrl, spkiPin } = await startMockPairBackend({ hostUrls: { lan: serverLanUrl } });

    const { config } = await pairWithInvite({
      hostUrl,
      inviteCode: formatLinkInvitation("AB12CD34", spkiPin),
      licenseKey: hostKey,
      deviceId: "device-pair-3",
      configDir: dir,
    });

    expect(config.hostUrls.lan).toBe(serverLanUrl);
  });
});
