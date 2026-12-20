import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import {
  ClientDocumentUploadError,
  collectUploadFilesFromPaths,
  uploadCaseDocumentToHost,
  uploadCaseDocumentsFromPaths,
} from "../electron/praxia-link/document-upload.js";

describe("praxia-link document upload", () => {
  let dir: string;
  let filePath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pl-upload-"));
    filePath = join(dir, "piece.pdf");
    writeFileSync(filePath, "%PDF-1.4 test content");
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("uploadCaseDocumentToHost sends octet-stream with Bearer token and filename header", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: "doc-1" }] }),
    });

    await uploadCaseDocumentToHost({
      hostUrl: "https://host.tail.ts.net/",
      deviceToken: "device-token-secret",
      caseId: "case-abc",
      filePath,
      fetch: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://host.tail.ts.net/v1/cases/case-abc/documents/upload");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Accept: "application/json",
      Authorization: "Bearer device-token-secret",
      "Content-Type": "application/octet-stream",
      "X-Praxia-Filename": encodeURIComponent("piece.pdf"),
    });
    expect(Buffer.from(init.body as ArrayBuffer).toString()).toContain("%PDF-1.4");
  });

  it("uploadCaseDocumentToHost throws on HTTP error", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 403 });

    await expect(
      uploadCaseDocumentToHost({
        hostUrl: "https://host.tail.ts.net",
        deviceToken: "token",
        caseId: "case-abc",
        filePath,
        fetch: fetchMock,
      }),
    ).rejects.toBeInstanceOf(ClientDocumentUploadError);
  });

  it("uploadCaseDocumentsFromPaths uploads each file from a directory pick", async () => {
    const nestedDir = join(dir, "dossier");
    mkdirSync(nestedDir);
    writeFileSync(join(nestedDir, "note.txt"), "hello");

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: "doc-1" }] }),
    });

    const result = await uploadCaseDocumentsFromPaths({
      hostUrl: "https://host.tail.ts.net",
      deviceToken: "device-token-secret",
      caseId: "case-abc",
      paths: [nestedDir],
      fetch: fetchMock,
    });

    expect(result.uploadedCount).toBe(1);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["X-Praxia-Filename"]).toBe(
      encodeURIComponent("note.txt"),
    );
  });

  it("collectUploadFilesFromPaths rejects empty directories", async () => {
    const emptyDir = join(dir, "empty");
    mkdirSync(emptyDir);

    await expect(collectUploadFilesFromPaths([emptyDir])).rejects.toBeInstanceOf(
      ClientDocumentUploadError,
    );
  });
});
