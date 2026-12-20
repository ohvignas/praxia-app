import { parseLegalPackManifest, verifyManifestSignature } from "./manifest.js";
import type { LegalPackManifest } from "./types.js";

export type LegalPackUpdateAction = "install" | "update" | "none";

export interface InstalledLegalPack {
  packId: string;
  jurisdictionId: LegalPackManifest["jurisdictionId"];
  version: string;
}

export interface LegalPackUpdatePlan {
  action: LegalPackUpdateAction;
  packId: string;
  jurisdictionId: LegalPackManifest["jurisdictionId"];
  targetVersion: string;
  rollbackVersion: string | null;
  stagingDirName: string | null;
  artifacts: LegalPackManifest["artifacts"];
  artifactCount: number;
  totalBytes: number;
  reason: string;
}

export function planLegalPackUpdate(input: {
  installed: InstalledLegalPack | null;
  remote: unknown;
  signature: string;
  signaturePublicKey: string;
  currentAppVersion: string;
}): LegalPackUpdatePlan {
  const remote = parseLegalPackManifest(input.remote);
  if (!verifyManifestSignature(remote, input.signature, input.signaturePublicKey)) {
    throw new Error("legal pack signature invalid");
  }
  assertComparableVersion(input.currentAppVersion, "current app version");
  if (comparePackVersions(input.currentAppVersion, remote.minAppVersion) < 0) {
    throw new Error(`legal pack requires app version ${remote.minAppVersion}`);
  }

  if (input.installed === null) {
    return {
      action: "install",
      packId: remote.packId,
      jurisdictionId: remote.jurisdictionId,
      targetVersion: remote.version,
      rollbackVersion: null,
      stagingDirName: stagingDirName(remote),
      artifacts: remote.artifacts,
      artifactCount: remote.artifacts.length,
      totalBytes: totalArtifactBytes(remote),
      reason: "no local legal pack installed",
    };
  }

  if (input.installed.packId !== remote.packId || input.installed.jurisdictionId !== remote.jurisdictionId) {
    throw new Error("legal pack jurisdiction mismatch");
  }
  assertComparableVersion(input.installed.version, "installed legal pack version");

  if (comparePackVersions(remote.version, input.installed.version) > 0) {
    return {
      action: "update",
      packId: remote.packId,
      jurisdictionId: remote.jurisdictionId,
      targetVersion: remote.version,
      rollbackVersion: input.installed.version,
      stagingDirName: stagingDirName(remote),
      artifacts: remote.artifacts,
      artifactCount: remote.artifacts.length,
      totalBytes: totalArtifactBytes(remote),
      reason: `remote ${remote.version} is newer than local ${input.installed.version}`,
    };
  }

  return {
    action: "none",
    packId: remote.packId,
    jurisdictionId: remote.jurisdictionId,
    targetVersion: input.installed.version,
    rollbackVersion: null,
    stagingDirName: null,
    artifacts: [],
    artifactCount: 0,
    totalBytes: 0,
    reason: "local legal pack is current",
  };
}

export function comparePackVersions(a: string, b: string): number {
  const left = numericVersionParts(a);
  const right = numericVersionParts(b);

  while (true) {
    const leftPart = left.next();
    const rightPart = right.next();
    if (leftPart.done === true && rightPart.done === true) return 0;

    const diff = (leftPart.done === true ? 0 : leftPart.value) - (rightPart.done === true ? 0 : rightPart.value);
    if (diff !== 0) return diff;
  }
}

function stagingDirName(manifest: LegalPackManifest): string {
  return `${manifest.packId}-${manifest.version}.staging`;
}

function totalArtifactBytes(manifest: LegalPackManifest): number {
  return manifest.artifacts.reduce((sum, artifact) => sum + artifact.bytes, 0);
}

function* numericVersionParts(version: string): Generator<number> {
  for (const part of version.split(".")) {
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`invalid version part: ${part}`);
    }
    yield value;
  }
}

function assertComparableVersion(version: string, label: string): void {
  if (version.length === 0 || version.split(".").some((part) => part.length === 0)) {
    throw new Error(`invalid ${label}`);
  }
  for (const part of version.split(".")) {
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`invalid ${label}`);
    }
  }
}
