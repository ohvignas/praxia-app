// Content validation for uploaded client documents BEFORE they reach the native
// parsers (Docling / poppler / Tesseract) or are stored. Defends against three
// upload threats for a legal desktop app:
//   - oversized files / zip-bombs (size cap),
//   - extension spoofing (a .pdf that is really something else) via magic-byte check,
//   - unsupported/unknown types reaching a parser.
// This is a built-in check (no external dependency); a heavier AV (ClamAV) can be
// layered on top later as defense-in-depth.
import { extname } from "node:path";

/** Hard cap on a single uploaded document. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

interface Signature {
  readonly exts: readonly string[];
  readonly magic: readonly number[];
}

// Magic-byte signatures for the binary types the converter can handle.
const SIGNATURES: readonly Signature[] = [
  { exts: [".pdf"], magic: [0x25, 0x50, 0x44, 0x46] }, // %PDF
  { exts: [".png"], magic: [0x89, 0x50, 0x4e, 0x47] },
  { exts: [".jpg", ".jpeg"], magic: [0xff, 0xd8, 0xff] },
  { exts: [".webp"], magic: [0x52, 0x49, 0x46, 0x46] }, // RIFF (WEBP container)
  // Zip-based Office / OpenDocument / epub.
  { exts: [".docx", ".xlsx", ".pptx", ".odt", ".ods", ".odp", ".epub", ".zip"], magic: [0x50, 0x4b] }, // PK
  // Legacy OLE2 compound (.doc/.xls/.ppt/.msg).
  { exts: [".doc", ".xls", ".ppt", ".msg"], magic: [0xd0, 0xcf, 0x11, 0xe0] },
];

// Text-like types have no reliable magic header; they are accepted and the converter
// reads them as UTF-8 text.
const TEXT_EXTS = new Set([".txt", ".csv", ".json", ".md", ".html", ".htm", ".eml", ".rtf"]);

export interface UploadScanResult {
  readonly ok: boolean;
  readonly reason?: string;
}

/**
 * Validate an upload from its header bytes + total size. `header` only needs the
 * first few bytes (magic); `totalSize` is the full file size.
 */
export function scanUploadBytes(filename: string, header: Buffer, totalSize: number): UploadScanResult {
  if (totalSize <= 0) {
    return { ok: false, reason: "fichier vide" };
  }
  if (totalSize > MAX_UPLOAD_BYTES) {
    const mb = Math.round(totalSize / 1024 / 1024);
    return { ok: false, reason: `fichier trop volumineux (${mb} Mo, limite ${MAX_UPLOAD_BYTES / 1024 / 1024} Mo)` };
  }
  const ext = extname(filename).toLowerCase();
  if (TEXT_EXTS.has(ext)) {
    return { ok: true };
  }
  const signature = SIGNATURES.find((s) => s.exts.includes(ext));
  if (!signature) {
    return { ok: false, reason: `type de fichier non pris en charge : ${ext || "(sans extension)"}` };
  }
  const matches = signature.magic.every((byte, i) => header[i] === byte);
  if (!matches) {
    return {
      ok: false,
      reason: `le contenu ne correspond pas à l'extension ${ext} (fichier corrompu ou déguisé)`,
    };
  }
  return { ok: true };
}
