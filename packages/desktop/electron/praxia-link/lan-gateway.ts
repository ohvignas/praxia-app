import {
  createSign,
  generateKeyPairSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import defaultHttp from "node:http";
import defaultHttps, { type Server as HttpsServer } from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";

import { computeSpkiPin } from "./cert-pin.js";

export interface LanCert {
  certPem: string;
  keyPem: string;
  spkiPin: string;
}

export interface StartLanGatewayOptions {
  bindAddress: string;
  port: number;
  backendPort: number;
  certPem?: string;
  keyPem?: string;
  http?: typeof defaultHttp;
  https?: typeof defaultHttps;
}

export interface LanGatewayHandle {
  server: HttpsServer;
  certPem: string;
  keyPem: string;
  spkiPin: string;
}

function encodeLen(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function seq(...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([0x30]), encodeLen(body.length), body]);
}

function set(...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([0x31]), encodeLen(body.length), body]);
}

function intBytes(buf: Buffer): Buffer {
  let b = buf;
  while (b.length > 1 && b[0] === 0 && ((b[1] ?? 0) & 0x80) === 0) {
    b = b.subarray(1);
  }
  if (b[0]! & 0x80) {
    b = Buffer.concat([Buffer.from([0x00]), b]);
  }
  return Buffer.concat([Buffer.from([0x02]), encodeLen(b.length), b]);
}

function oid(value: string): Buffer {
  const parts = value.split(".").map(Number);
  const bytes: number[] = [parts[0]! * 40 + parts[1]!];
  for (let i = 2; i < parts.length; i++) {
    let n = parts[i]!;
    const stack: number[] = [];
    do {
      stack.unshift(n & 0x7f);
      n >>= 7;
    } while (n > 0);
    for (let j = 0; j < stack.length - 1; j++) {
      stack[j]! |= 0x80;
    }
    bytes.push(...stack);
  }
  const body = Buffer.from(bytes);
  return Buffer.concat([Buffer.from([0x06]), encodeLen(body.length), body]);
}

function nullVal(): Buffer {
  return Buffer.from([0x05, 0x00]);
}

function utf8(value: string): Buffer {
  const body = Buffer.from(value, "utf8");
  return Buffer.concat([Buffer.from([0x0c]), encodeLen(body.length), body]);
}

function bitStr(data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from([0x00]), data]);
  return Buffer.concat([Buffer.from([0x03]), encodeLen(body.length), body]);
}

function utcTime(date: Date): Buffer {
  const y = date.getUTCFullYear() % 100;
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const h = String(date.getUTCHours()).padStart(2, "0");
  const mi = String(date.getUTCMinutes()).padStart(2, "0");
  const s = String(date.getUTCSeconds()).padStart(2, "0");
  const body = Buffer.from(`${y}${m}${d}${h}${mi}${s}Z`, "ascii");
  return Buffer.concat([Buffer.from([0x17]), encodeLen(body.length), body]);
}

function nameFromCn(cn: string): Buffer {
  return seq(set(seq(oid("2.5.4.3"), utf8(cn))));
}

function createSelfSignedCertPem(
  privateKey: KeyObject,
  publicKeySpkiDer: Buffer,
  cn = "Praxia Link LAN",
): string {
  const version = Buffer.concat([
    Buffer.from([0xa0]),
    encodeLen(3),
    Buffer.from([0x02, 0x01, 0x02]),
  ]);
  const serial = intBytes(randomBytes(8));
  const sigAlg = seq(oid("1.2.840.113549.1.1.11"), nullVal());
  const validity = seq(
    utcTime(new Date(Date.now() - 60_000)),
    utcTime(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)),
  );
  const subject = nameFromCn(cn);
  const tbs = seq(version, serial, sigAlg, subject, validity, subject, publicKeySpkiDer);
  const sign = createSign("SHA256");
  sign.update(tbs);
  const signature = sign.sign(privateKey);
  const certDer = seq(tbs, sigAlg, bitStr(signature));
  const b64 = certDer.toString("base64").match(/.{1,64}/g)?.join("\n") ?? "";
  return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
}

/** Load persisted LAN TLS material or generate + store on first use. */
export function loadOrCreateLanCert(dir: string): LanCert {
  const tlsDir = join(dir, "link", "tls");
  const certPath = join(tlsDir, "cert.pem");
  const keyPath = join(tlsDir, "key.pem");

  if (existsSync(certPath) && existsSync(keyPath)) {
    const certPem = readFileSync(certPath, "utf8");
    const keyPem = readFileSync(keyPath, "utf8");
    return {
      certPem,
      keyPem,
      spkiPin: computeSpkiPin(certPem),
    };
  }

  const generated = generateLanCert();
  mkdirSync(tlsDir, { recursive: true, mode: 0o700 });
  writeFileSync(certPath, generated.certPem, { mode: 0o600 });
  writeFileSync(keyPath, generated.keyPem, { mode: 0o600 });
  return generated;
}

/** Generate a self-signed RSA-4096 LAN certificate and SPKI pin. */
export function generateLanCert(): LanCert {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 4096,
  });
  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  const certPem = createSelfSignedCertPem(privateKey, spkiDer);
  const keyPem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  return {
    certPem,
    keyPem,
    spkiPin: computeSpkiPin(certPem),
  };
}

function proxyRequest(
  req: IncomingMessage,
  res: ServerResponse,
  backendPort: number,
  http: typeof defaultHttp,
): void {
  const clientIp = req.socket.remoteAddress ?? "unknown";
  const headers = {
    ...req.headers,
    host: `127.0.0.1:${backendPort}`,
    "x-praxia-link-proxied": "1",
    "x-praxia-link-client-ip": clientIp,
  };
  const proxyReq = http.request(
    {
      hostname: "127.0.0.1",
      port: backendPort,
      path: req.url,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );

  proxyReq.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(502);
    }
    res.end();
  });

  req.pipe(proxyReq);
}

/** Start an HTTPS LAN gateway proxying to the local backend. */
export function startLanGateway(options: StartLanGatewayOptions): Promise<LanGatewayHandle> {
  const http = options.http ?? defaultHttp;
  const https = options.https ?? defaultHttps;
  const cert =
    options.certPem && options.keyPem
      ? { certPem: options.certPem, keyPem: options.keyPem, spkiPin: computeSpkiPin(options.certPem) }
      : generateLanCert();

  const server = https.createServer(
    { cert: cert.certPem, key: cert.keyPem },
    (req, res) => proxyRequest(req, res, options.backendPort, http),
  );

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.bindAddress, () => {
      server.off("error", reject);
      resolve({
        server,
        certPem: cert.certPem,
        keyPem: cert.keyPem,
        spkiPin: cert.spkiPin,
      });
    });
  });
}

/** Stop the LAN gateway HTTPS server. */
export function stopLanGateway(server: HttpsServer): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
