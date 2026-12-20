import { createHash, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { isAbsolute, win32 } from "node:path";

import {
  DeltaManifestSchema,
  LegalPackManifestSchema,
  ReleaseNotesIndexSchema,
  ReleaseNotesSchema,
  type DeltaManifest,
  type LegalPackManifest,
  type ReleaseNotes,
  type ReleaseNotesIndex,
} from "./types.js";

export function parseLegalPackManifest(input: unknown): LegalPackManifest {
  const manifest = LegalPackManifestSchema.parse(input);
  for (const artifact of manifest.artifacts) {
    if (isUnsafeArtifactPath(artifact.path)) {
      throw new Error("invalid legal pack artifact path");
    }
  }
  return manifest;
}

export function parseDeltaManifest(input: unknown): DeltaManifest {
  const manifest = DeltaManifestSchema.parse(input);
  for (const artifact of manifest.artifacts) {
    if (isUnsafeArtifactPath(artifact.path)) {
      throw new Error("invalid legal pack artifact path");
    }
  }
  return manifest;
}

/** Valide une note de version (changelog). Non signée — texte UI non-autoritaire. */
export function parseReleaseNotes(input: unknown): ReleaseNotes {
  return ReleaseNotesSchema.parse(input);
}

/** Valide l'index des notes de version. */
export function parseReleaseNotesIndex(input: unknown): ReleaseNotesIndex {
  return ReleaseNotesIndexSchema.parse(input);
}

export function hashManifest(manifest: LegalPackManifest): string {
  return createHash("sha256").update(canonicalJson(manifest)).digest("hex");
}

/** Signataire : octets → signature base64 (PEM en mémoire, ou signature différée). */
export type PackSigner = (bytes: Uint8Array) => string;

/** Préfixe des signatures différées (placeholders remplacés plus tard par le signataire). */
export const DEFERRED_SIGNATURE_PREFIX = "DEFERRED-SIGNATURE:";

/** Placeholder d'une signature différée, indexé par le sha256 (hex) des octets à signer. */
export function deferredPlaceholder(sha256Hex: string): string {
  return `${DEFERRED_SIGNATURE_PREFIX}${sha256Hex}`;
}

/** Signataire Ed25519 depuis une clé privée PEM (comportement historique). */
export function pemSigner(privateKeyPem: string): PackSigner {
  if (privateKeyPem.trim().length === 0) throw new Error("legal pack private key is required");
  return (bytes) => cryptoSign(null, Buffer.from(bytes), privateKeyPem).toString("base64");
}

function resolveSigner(signer: string | PackSigner): PackSigner {
  return typeof signer === "string" ? pemSigner(signer) : signer;
}

export function signManifest(manifest: LegalPackManifest, signer: string | PackSigner): string {
  return resolveSigner(signer)(manifestBytes(manifest));
}

export function verifyManifestSignature(manifest: LegalPackManifest, signature: string, publicKeyPem: string): boolean {
  if (publicKeyPem.trim().length === 0 || !isEd25519Signature(signature)) return false;
  try {
    return cryptoVerify(null, manifestBytes(manifest), publicKeyPem, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

/**
 * Signe un objet quelconque (Ed25519 sur son canonicalJson). Sert à authentifier
 * des structures hors-manifest, ex. `delta/index.json` (la table de routage des
 * deltas — sinon non signée = redirection/downgrade possible côté serveur).
 */
export function signCanonical(value: unknown, signer: string | PackSigner): string {
  return resolveSigner(signer)(Buffer.from(canonicalJson(value), "utf8"));
}

/** Vérifie une signature `signCanonical`. */
export function verifyCanonical(value: unknown, signature: string, publicKeyPem: string): boolean {
  if (publicKeyPem.trim().length === 0 || !isEd25519Signature(signature)) return false;
  try {
    return cryptoVerify(null, Buffer.from(canonicalJson(value), "utf8"), publicKeyPem, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

export function signDeltaManifest(manifest: DeltaManifest, signer: string | PackSigner): string {
  return resolveSigner(signer)(deltaManifestBytes(manifest));
}

export function verifyDeltaManifestSignature(
  manifest: DeltaManifest,
  signature: string,
  publicKeyPem: string,
): boolean {
  if (publicKeyPem.trim().length === 0 || !isEd25519Signature(signature)) return false;
  try {
    return cryptoVerify(null, deltaManifestBytes(manifest), publicKeyPem, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
}

function isUnsafeArtifactPath(path: string): boolean {
  return (
    path.includes("..") ||
    path.includes("\\") ||
    isAbsolute(path) ||
    win32.isAbsolute(path) ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)
  );
}

function manifestBytes(manifest: LegalPackManifest): Buffer {
  return Buffer.from(canonicalJson(manifest), "utf8");
}

function deltaManifestBytes(manifest: DeltaManifest): Buffer {
  return Buffer.from(canonicalJson(manifest), "utf8");
}

function isEd25519Signature(signature: string): boolean {
  if (signature.length === 0 || signature.length % 4 !== 0) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(signature)) return false;
  return Buffer.from(signature, "base64").length === 64;
}
