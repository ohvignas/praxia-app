import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { assessLegalPackFreshness } from "./freshness.js";
import { findLegalLibraryDocument } from "./library-index.js";
import { parseLegalPackManifest } from "./manifest.js";
import { searchLegalLibrary } from "./legal-search.js";
import type { JurisdictionId, LegalPackManifest } from "./types.js";

// Neutralize prompt-structure delimiters in retrieved content so a (poisoned) legal
// snippet or a user-selected passage cannot forge a tag/instruction when this context
// is fed to the model alongside the tag-structured system prompt (prompt injection).
function sanitizeForPrompt(text: string): string {
  return text.replace(/</g, "‹").replace(/>/g, "›");
}

export async function buildLegalToolContext(input: {
  packDir: string;
  jurisdictionId: JurisdictionId;
  query: string;
  selectedPassage?: { documentId: string; text: string };
  limit: number;
}): Promise<string> {
  const [hits, selectedDocument, manifest] = await Promise.all([
    searchLegalLibrary({ packDir: input.packDir, query: input.query, limit: input.limit }),
    input.selectedPassage
      ? findLegalLibraryDocument({
          packDir: input.packDir,
          documentId: input.selectedPassage.documentId,
        })
      : Promise.resolve(null),
    readManifest(input.packDir),
  ]);

  const header = [
    "Outil Praxia utilise: searchLegalLibrary.",
    "Base juridique locale installee. Utiliser ces extraits uniquement s'ils sont pertinents.",
    "Citation obligatoire: citation + source officielle.",
    "Si la base installee ne couvre pas la question, le dire clairement.",
  ].join("\n");
  const sections = [header];

  if (input.selectedPassage !== undefined) {
    if (selectedDocument === null)
      throw new Error("selected legal document was not found in local pack");
    if (!selectedDocument.text.includes(input.selectedPassage.text)) {
      throw new Error("selected passage was not found in local legal document");
    }
  }

  if (hits.length === 0 && input.selectedPassage === undefined) return "";

  if (manifest !== null) {
    sections.push(`Couverture installee: ${manifest.coverage.label}`);
    sections.push(`Note: ${manifest.coverage.canonicalNotice}`);
    const freshness = assessLegalPackFreshness({
      jurisdictionId: input.jurisdictionId,
      sourceSnapshot: manifest.sourceSnapshot,
    });
    sections.push(`Fraicheur: ${freshness.status} - ${freshness.reason}`);
  }

  if (input.selectedPassage !== undefined && selectedDocument !== null) {
    sections.push(
      [
        "Passage selectionne:",
        `[${sanitizeForPrompt(selectedDocument.citation)}] ${sanitizeForPrompt(selectedDocument.title)}`,
        sanitizeForPrompt(input.selectedPassage.text),
        `Source officielle: ${sanitizeForPrompt(selectedDocument.url)}`,
      ].join("\n"),
    );
  }

  for (const hit of hits.slice(0, input.limit)) {
    sections.push(
      [
        `[${sanitizeForPrompt(hit.citation)}] ${sanitizeForPrompt(hit.title)}`,
        sanitizeForPrompt(hit.text),
        `Source officielle: ${sanitizeForPrompt(hit.url)}`,
      ].join("\n"),
    );
  }

  return sections.join("\n\n");
}

async function readManifest(packDir: string): Promise<LegalPackManifest | null> {
  const path = join(packDir, "manifest.json");
  if (!(await fileExists(path))) return null;
  return parseLegalPackManifest(JSON.parse(await readFile(path, "utf8")));
}

async function fileExists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) !== null;
}
