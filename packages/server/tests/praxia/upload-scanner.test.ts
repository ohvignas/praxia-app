import { describe, expect, it } from "vitest";

import { MAX_UPLOAD_BYTES, scanUploadBytes } from "../../src/api/v1/praxia/cases/upload-scanner.js";

const PDF = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]); // %PDF-1.4
const PK = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // zip / docx
const EXE = Buffer.from([0x4d, 0x5a, 0x90, 0x00]); // MZ (windows executable)

describe("scanUploadBytes", () => {
  it("accepts a real PDF (magic matches extension)", () => {
    expect(scanUploadBytes("contrat.pdf", PDF, PDF.length)).toEqual({ ok: true });
  });

  it("accepts a real docx (PK zip magic)", () => {
    expect(scanUploadBytes("conclusions.docx", PK, 2048)).toEqual({ ok: true });
  });

  it("rejects an executable disguised as a PDF (extension spoofing)", () => {
    const result = scanUploadBytes("malware.pdf", EXE, EXE.length);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/ne correspond pas/);
  });

  it("rejects an oversized upload (zip-bomb / DoS)", () => {
    const result = scanUploadBytes("huge.pdf", PDF, MAX_UPLOAD_BYTES + 1);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/trop volumineux/);
  });

  it("rejects an empty upload", () => {
    expect(scanUploadBytes("x.pdf", Buffer.alloc(0), 0).ok).toBe(false);
  });

  it("rejects an unsupported file type", () => {
    const result = scanUploadBytes("script.exe", EXE, EXE.length);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/non pris en charge/);
  });

  it("accepts text types without a magic header", () => {
    expect(scanUploadBytes("notes.txt", Buffer.from("anything"), 8)).toEqual({ ok: true });
    expect(scanUploadBytes("data.csv", Buffer.from("a,b,c"), 5)).toEqual({ ok: true });
  });
});
