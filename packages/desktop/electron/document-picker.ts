import { statSync } from "node:fs";
import path from "node:path";

export interface PickDocumentResult {
  canceled: boolean;
  filePaths: string[];
}

export function normalizePickedDocumentPaths(result: PickDocumentResult): { canceled: boolean; paths: string[] } {
  if (result.canceled) return { canceled: true, paths: [] };
  return {
    canceled: false,
    paths: result.filePaths.filter((filePath) => path.isAbsolute(filePath)),
  };
}

/**
 * Nature de chaque chemin choisi. Le renderer ne peut pas la deviner d'après le nom (« Client S.A.S », « Dupont.SARL »
 * ont un point sans être des fichiers) : il n'écarte avant l'envoi que les fichiers d'un format refusé.
 * - `directories` : les dossiers ;
 * - `missing` : les chemins disparus (déplacés ou supprimés entre le choix et la lecture), à dire comme tels plutôt
 *   que « format non pris en charge ».
 */
export function classifyPickedPaths(paths: readonly string[]): { directories: string[]; missing: string[] } {
  const directories: string[] = [];
  const missing: string[] = [];
  for (const p of paths) {
    try {
      if (statSync(p).isDirectory()) directories.push(p);
    } catch {
      missing.push(p);
    }
  }
  return { directories, missing };
}
