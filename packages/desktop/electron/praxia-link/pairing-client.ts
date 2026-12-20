import { randomBytes } from "node:crypto";
import https from "node:https";
import * as os from "node:os";
import type { TLSSocket } from "node:tls";
import { URL } from "node:url";

import { computeSpkiPin } from "./cert-pin.js";
import { buildPairProof } from "./pair-proof.js";
import { connectAsClient, parseLinkInvitation, type ClientPraxiaLinkConfig } from "./config.js";

export interface PairWithInviteInput {
  hostUrl: string;
  /** Invitation saisie par l'utilisateur : « CODE.EMPREINTE » (cf. parseLinkInvitation). */
  inviteCode: string;
  licenseKey: string;
  deviceId: string;
  configDir: string;
  /** Test hook — defaults to HTTPS pair request (not global fetch). */
  pairRequest?: typeof postPairHttps;
}

export interface PairWithInviteResult {
  config: ClientPraxiaLinkConfig;
  approvalPending: boolean;
}

interface PairHttpsResponse {
  statusCode: number;
  body: string;
}

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

export function mapPairError(message: string | undefined): string {
  switch (message) {
    case "invalid_pair_request":
      return "invalid_request";
    case "invalid_invite":
    case "invite_expired":
      return "invalid_invite";
    case "invalid_proof":
      return "invalid_proof";
    case "host_not_enabled":
      return "host_not_enabled";
    case "host_license_unavailable":
      return "host_license_unavailable";
    default:
      return "pair_failed";
  }
}

/** Certificat présenté par le serveur ≠ empreinte de l'invitation. */
export class CertPinMismatchError extends Error {
  constructor() {
    super("cert_pin_mismatch");
    this.name = "CertPinMismatchError";
  }
}

/**
 * POST pair en HTTPS, épinglé sur l'empreinte SPKI issue de l'invitation.
 *
 * Le certificat de l'hôte est auto-signé : la validation CA est donc coupée
 * (`rejectUnauthorized: false`) et remplacée par l'épinglage. Les en-têtes et
 * le corps ne sont écrits qu'APRÈS `secureConnect` et contrôle de l'empreinte ;
 * en cas d'écart, la socket est détruite sans qu'aucun octet applicatif parte.
 */
export function postPairHttps(
  hostUrl: string,
  body: unknown,
  expectedCertPin: string,
): Promise<PairHttpsResponse> {
  const url = new URL(`${normalizeBaseUrl(hostUrl)}/v1/link/pair`);
  const payload = JSON.stringify(body);
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;

  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    const req = https.request(
      {
        hostname: url.hostname,
        port,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
        // Connexion neuve (pas de socket réutilisée ni de session TLS reprise) :
        // l'empreinte est contrôlée sur CE handshake.
        agent: false,
        rejectUnauthorized: false,
      },
      (res) => {
        let responseBody = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          responseBody += chunk;
        });
        res.on("end", () => {
          if (settled) return;
          settled = true;
          resolve({ statusCode: res.statusCode ?? 0, body: responseBody });
        });
      },
    );
    req.on("error", (error) => fail(error));

    req.once("socket", (rawSocket) => {
      const socket = rawSocket as TLSSocket;
      socket.once("secureConnect", () => {
        let presentedPin: string | null = null;
        try {
          const der = socket.getPeerCertificate(true)?.raw;
          presentedPin = der ? computeSpkiPin(der) : null;
        } catch {
          presentedPin = null;
        }
        if (presentedPin !== expectedCertPin) {
          const error = new CertPinMismatchError();
          fail(error);
          req.destroy(error);
          return;
        }
        // Empreinte vérifiée : seulement maintenant, en-têtes + corps partent.
        req.end(payload);
      });
    });
  });
}

export async function pairWithInvite(input: PairWithInviteInput): Promise<PairWithInviteResult> {
  const pairRequest = input.pairRequest ?? postPairHttps;
  const hostUrl = normalizeBaseUrl(input.hostUrl.trim());
  if (!hostUrl) {
    throw new Error("invalid_request");
  }
  // Lève invite_missing_fingerprint (ancien code à 8 caractères) ou
  // invalid_invite_format : aucune connexion sans empreinte hors bande.
  const { code: inviteCode, certPin: expectedCertPin } = parseLinkInvitation(input.inviteCode);

  const nonce = randomBytes(16).toString("base64url");
  const { sub, seat, proof } = buildPairProof({
    licenseKey: input.licenseKey,
    deviceId: input.deviceId,
    nonce,
  });

  let response: PairHttpsResponse;
  try {
    response = await pairRequest(hostUrl, {
      inviteCode,
      deviceId: input.deviceId,
      deviceLabel: os.hostname(),
      sub,
      seat,
      nonce,
      proof,
    }, expectedCertPin);
  } catch (error) {
    if (error instanceof CertPinMismatchError) throw error;
    throw new Error("network");
  }

  if (response.statusCode < 200 || response.statusCode >= 300) {
    let reason = "pair_failed";
    try {
      const body = JSON.parse(response.body) as { error?: { message?: string } };
      reason = mapPairError(body.error?.message);
    } catch {
      reason = "network";
    }
    throw new Error(reason);
  }

  const data = JSON.parse(response.body) as {
    deviceToken?: string;
    status?: "pending" | "active";
    hostUrls?: { tailscale?: string; lan?: string };
    certPin?: string;
  };

  if (typeof data.deviceToken !== "string" || data.deviceToken.length < 32) {
    throw new Error("pair_failed");
  }

  const hostUrls = { ...(data.hostUrls ?? {}) };
  if (!hostUrls.lan) {
    hostUrls.lan = hostUrl;
  }

  // Le certPin renvoyé par le serveur n'est pas une source de confiance : au
  // mieux un contrôle de cohérence. Seule l'empreinte de l'invitation (vérifiée
  // sur le handshake) est épinglée.
  if (data.certPin !== undefined && data.certPin !== expectedCertPin) {
    throw new CertPinMismatchError();
  }

  let hostName: string;
  try {
    hostName = new URL(hostUrl).hostname;
  } catch {
    hostName = hostUrl;
  }

  const config = connectAsClient(input.configDir, {
    hostName,
    hostUrls,
    deviceToken: data.deviceToken,
    certPin: expectedCertPin,
    preferredChannel: "auto",
  });

  return {
    config,
    approvalPending: data.status === "pending",
  };
}
