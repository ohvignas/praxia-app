import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";

import { z } from "zod";

import { parseLegalPackManifest } from "./manifest.js";
import { JurisdictionIdSchema, LegalSourceKindSchema, type JurisdictionId } from "./types.js";

export const InstalledLegalPackRecordSchema = z.object({
  packId: z.string().min(1),
  jurisdictionId: JurisdictionIdSchema,
  version: z.string().min(1),
  activeDir: z.string().min(1),
  installedAt: z.string().datetime(),
  previousVersion: z.string().nullable(),
  generatedAt: z.string().datetime().optional(),
  coverage: z
    .object({
      label: z.string().min(1),
      canonicalNotice: z.string().min(1),
      jurisdictions: z.array(JurisdictionIdSchema).min(1),
      sourceKinds: z.array(LegalSourceKindSchema).min(1),
    })
    .optional(),
  sourceSnapshot: z
    .array(
      z.object({
        sourceId: z.string().min(1),
        checkedAt: z.string().datetime(),
        upstreamVersion: z.string().min(1),
      }),
    )
    .optional(),
});

export type InstalledLegalPackRecord = z.infer<typeof InstalledLegalPackRecordSchema>;

export function legalKnowledgeRoot(dataRoot: string): string {
  return join(dataRoot, "legal-knowledge");
}

export async function listInstalledLegalPacks(
  dataRoot: string,
): Promise<InstalledLegalPackRecord[]> {
  const activeRoot = join(legalKnowledgeRoot(dataRoot), "active");
  const entries = await readdir(activeRoot, { withFileTypes: true }).catch(() => []);
  const records: InstalledLegalPackRecord[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const record = await readInstallRecord(join(activeRoot, entry.name)).catch(() => null);
    if (record) records.push(record);
  }

  return records.sort((left, right) => left.jurisdictionId.localeCompare(right.jurisdictionId));
}

export async function activateLegalPack(input: {
  dataRoot: string;
  stagingDir: string;
}): Promise<InstalledLegalPackRecord> {
  const root = legalKnowledgeRoot(input.dataRoot);
  const stagingRoot = join(root, "staging");
  const stagingDir = resolve(input.stagingDir);
  assertInside(stagingDir, stagingRoot, "legal pack staging directory");

  const manifest = parseLegalPackManifest(
    JSON.parse(await readFile(join(stagingDir, "manifest.json"), "utf8")),
  );
  const activeRoot = join(root, "active");
  const rollbackRoot = join(root, "rollback", manifest.jurisdictionId);
  const activeDir = join(activeRoot, manifest.jurisdictionId);
  const previous = await readInstallRecord(activeDir).catch(() => null);

  await mkdir(activeRoot, { recursive: true });
  await mkdir(rollbackRoot, { recursive: true });

  if (previous !== null) {
    const rollbackDir = join(rollbackRoot, previous.version);
    await rm(rollbackDir, { recursive: true, force: true });
    await rename(activeDir, rollbackDir);
  } else {
    await rm(activeDir, { recursive: true, force: true });
  }

  await rename(stagingDir, activeDir);
  const record: InstalledLegalPackRecord = {
    packId: manifest.packId,
    jurisdictionId: manifest.jurisdictionId,
    version: manifest.version,
    activeDir,
    installedAt: new Date().toISOString(),
    previousVersion: previous?.version ?? null,
    generatedAt: manifest.generatedAt,
    coverage: manifest.coverage,
    sourceSnapshot: manifest.sourceSnapshot,
  };
  await writeFile(join(activeDir, "install-record.json"), JSON.stringify(record, null, 2));
  return record;
}

export async function rollbackLegalPack(input: {
  dataRoot: string;
  jurisdictionId: JurisdictionId;
}): Promise<InstalledLegalPackRecord> {
  const root = legalKnowledgeRoot(input.dataRoot);
  const activeDir = join(root, "active", input.jurisdictionId);
  const rollbackRoot = join(root, "rollback", input.jurisdictionId);
  const versions = (await readdir(rollbackRoot, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort(compareVersionNamesDescending);

  const version = versions[0];
  if (!version) throw new Error("no legal pack rollback available");

  const rollbackDir = join(rollbackRoot, version);
  const current = await readInstallRecord(activeDir).catch(() => null);
  if (current !== null) {
    const rollbackCurrentDir = join(rollbackRoot, current.version);
    await rm(rollbackCurrentDir, { recursive: true, force: true });
    await cp(activeDir, rollbackCurrentDir, { recursive: true });
  }

  await rm(activeDir, { recursive: true, force: true });
  await rename(rollbackDir, activeDir);

  const restoredManifest = parseLegalPackManifest(
    JSON.parse(await readFile(join(activeDir, "manifest.json"), "utf8")),
  );
  const record: InstalledLegalPackRecord = {
    packId: restoredManifest.packId,
    jurisdictionId: restoredManifest.jurisdictionId,
    version: restoredManifest.version,
    activeDir,
    installedAt: new Date().toISOString(),
    previousVersion: current?.version ?? null,
    generatedAt: restoredManifest.generatedAt,
    coverage: restoredManifest.coverage,
    sourceSnapshot: restoredManifest.sourceSnapshot,
  };
  await writeFile(join(activeDir, "install-record.json"), JSON.stringify(record, null, 2));
  return record;
}

async function readInstallRecord(activeDir: string): Promise<InstalledLegalPackRecord> {
  const record = InstalledLegalPackRecordSchema.parse(
    JSON.parse(await readFile(join(activeDir, "install-record.json"), "utf8")),
  );
  const manifest = await readActiveManifest(activeDir, record.jurisdictionId).catch(() => null);
  if (manifest === null) return record;
  return {
    ...record,
    generatedAt: manifest.generatedAt,
    coverage: manifest.coverage,
    sourceSnapshot: manifest.sourceSnapshot,
  };
}

async function readActiveManifest(
  activeDir: string,
  jurisdictionId: JurisdictionId,
): Promise<Pick<InstalledLegalPackRecord, "generatedAt" | "coverage" | "sourceSnapshot">> {
  const manifest = parseLegalPackManifest(
    JSON.parse(await readFile(join(activeDir, "manifest.json"), "utf8")),
  );
  if (manifest.jurisdictionId !== jurisdictionId)
    throw new Error("legal pack manifest jurisdiction mismatch");
  return {
    generatedAt: manifest.generatedAt,
    coverage: manifest.coverage,
    sourceSnapshot: manifest.sourceSnapshot,
  };
}

function assertInside(childPath: string, parentPath: string, label: string): void {
  const parent = resolve(parentPath);
  const child = resolve(childPath);
  const rel = relative(parent, child);
  if (rel !== "" && !rel.startsWith("..") && !rel.startsWith("/") && basename(child) !== "") return;
  throw new Error(`${label} must be inside Praxia legal knowledge storage`);
}

function compareVersionNamesDescending(left: string, right: string): number {
  return right.localeCompare(left, undefined, { numeric: true });
}
