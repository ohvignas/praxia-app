// Sweep de migration : chiffre en place les fichiers de pièces hérités (importés
// avant le chiffrement au repos). Idempotent (les fichiers déjà chiffrés sont
// détectés par leur magic header et sautés). Lancé en tâche de fond au boot —
// ne bloque jamais le démarrage, ne logge JAMAIS de contenu.
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { encryptFileInPlace, isEncryptedFile, sweepOrphanPlaintextTempDirs } from "./file-crypto.js";

interface SweepResult {
  migrated: number;
  skipped: number;
  failed: number;
}

/**
 * Walk `<dataDir>/case-documents/` recursively and encrypt any plaintext file
 * in-place. Already-encrypted files (magic header `PRXENC1\0`) are skipped.
 * Returns counts of migrated / skipped / failed files.
 * Missing `case-documents/` directory → returns zeros (no error).
 * Also removes orphan cleartext temp dirs (`sweepOrphanPlaintextTempDirs`).
 */
export async function encryptLegacyCaseFiles(dataDir: string): Promise<SweepResult> {
  const result: SweepResult = { migrated: 0, skipped: 0, failed: 0 };

  // Même passe de boot : supprimer les temporaires en clair (`praxia-dec-*`)
  // laissés par un backend tué en plein rendu/OCR.
  await sweepOrphanPlaintextTempDirs();

  const caseDocsDir = join(dataDir, "case-documents");

  // Check that the directory exists before walking it.
  try {
    const s = await stat(caseDocsDir);
    if (!s.isDirectory()) return result;
  } catch {
    // ENOENT or any other stat error → nothing to migrate.
    return result;
  }

  await walkAndEncrypt(caseDocsDir, result);
  return result;
}

async function walkAndEncrypt(dir: string, result: SweepResult): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    let s;
    try {
      s = await stat(fullPath);
    } catch {
      result.failed++;
      console.warn("[vault] sweep: échec sur", fullPath, "stat failed");
      continue;
    }

    if (s.isDirectory()) {
      await walkAndEncrypt(fullPath, result);
    } else if (s.isFile()) {
      try {
        const header = await readFirst8Bytes(fullPath);
        if (isEncryptedFile(header)) {
          result.skipped++;
        } else {
          await encryptFileInPlace(fullPath);
          result.migrated++;
        }
      } catch (err) {
        result.failed++;
        console.warn("[vault] sweep: échec sur", fullPath, err);
      }
    }
  }
}

/** Read only the first 8 bytes of a file to check the magic header efficiently. */
async function readFirst8Bytes(filePath: string): Promise<Buffer> {
  const full = await readFile(filePath);
  return full.length >= 8 ? full.subarray(0, 8) : full;
}
