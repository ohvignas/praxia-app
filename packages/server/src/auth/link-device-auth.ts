import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

import type { PraxiaAuth, PraxiaIdentity } from "../api/v1/praxia/context.js";
import type { LinkStore } from "../persistence/link-store.js";
import { DEFAULT_CABINET_ID } from "../persistence/schema.js";

const LINK_DEVICE_IDENTITY: PraxiaIdentity = {
  userId: 42,
  cabinetId: DEFAULT_CABINET_ID,
  // Même périmètre de dossiers que l'hôte (un poste Link est un siège du cabinet), mais
  // `source: "link"` ferme les actions d'administration de l'hôte (requireHostIdentity).
  isAdmin: true,
  source: "link",
};

export interface PairedDeviceRecord {
  tokenHash: string;
  status: "pending" | "active" | "revoked";
}

/** Source of paired device token hashes — JSON file today, SQL in Task 3. */
export interface LinkDeviceAuthSource {
  listPairedDevices(): PairedDeviceRecord[];
}

export function createDbLinkDeviceAuthSource(store: LinkStore): LinkDeviceAuthSource {
  return {
    listPairedDevices(): PairedDeviceRecord[] {
      return store.listDevices({ status: "active" }).map((device) => ({
        tokenHash: device.token_hash,
        status: "active",
      }));
    },
  };
}

export function createFileLinkDeviceAuthSource(filePath: string): LinkDeviceAuthSource {
  return {
    listPairedDevices(): PairedDeviceRecord[] {
      try {
        const raw = readFileSync(filePath, "utf8");
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
          (entry): entry is PairedDeviceRecord =>
            typeof entry === "object" &&
            entry !== null &&
            typeof (entry as PairedDeviceRecord).tokenHash === "string" &&
            typeof (entry as PairedDeviceRecord).status === "string",
        );
      } catch {
        return [];
      }
    },
  };
}

function hashDeviceToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function verifyAgainstSource(source: LinkDeviceAuthSource, candidate: string): boolean {
  const candidateHash = hashDeviceToken(candidate);
  for (const device of source.listPairedDevices()) {
    if (device.status !== "active") continue;
    if (timingSafeStringEqual(device.tokenHash, candidateHash)) return true;
  }
  return false;
}

export function createLinkDeviceAuth(
  env: NodeJS.ProcessEnv,
  source?: LinkDeviceAuthSource,
): PraxiaAuth | null {
  const allowedToken = env.PRAXIA_LINK_ALLOWED_DEVICE_TOKEN?.trim();
  const filePath = env.PRAXIA_LINK_PAIRED_DEVICES_FILE?.trim();
  const fileSource = source ?? (filePath ? createFileLinkDeviceAuthSource(filePath) : null);

  if (!allowedToken && !fileSource) return null;

  return {
    verifyBearer: (candidate) => {
      if (!candidate) return Promise.resolve(null);

      if (allowedToken && timingSafeStringEqual(candidate, allowedToken)) {
        return Promise.resolve(LINK_DEVICE_IDENTITY);
      }

      if (fileSource && verifyAgainstSource(fileSource, candidate)) {
        return Promise.resolve(LINK_DEVICE_IDENTITY);
      }

      return Promise.resolve(null);
    },
  };
}
