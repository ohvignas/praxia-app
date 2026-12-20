import { afterEach, describe, expect, it, vi } from "vitest";

import { exportCaseDocx } from "../exports";

afterEach(() => vi.restoreAllMocks());

function docxResponse(disposition: string | null, status = 200): Response {
  return {
    ok: status < 400,
    status,
    statusText: status < 400 ? "OK" : "Bad Request",
    headers: new Headers(disposition ? { "Content-Disposition": disposition } : {}),
    blob: () => Promise.resolve(new Blob(["PK"], { type: "application/octet-stream" })),
  } as Response;
}

describe("exportCaseDocx", () => {
  it("POST l'export, lit le blob et le nom de fichier de Content-Disposition", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(docxResponse("attachment; filename*=UTF-8''DUP-2026-001-conclusions-2026-11-14.docx"));
    const out = await exportCaseDocx("case 1", { kind: "conclusions" });
    expect(out.filename).toBe("DUP-2026-001-conclusions-2026-11-14.docx");
    expect(out.blob.size).toBe(2);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/v1/cases/case%201/exports/docx");
    expect((init as RequestInit).method).toBe("POST");
    expect((init as RequestInit).body).toBe(JSON.stringify({ kind: "conclusions" }));
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer demo" });
  });

  it("sans en-tête Content-Disposition : nom de repli en .docx", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(docxResponse(null));
    const out = await exportCaseDocx("c1", { kind: "free", markdown: "x" });
    expect(out.filename).toBe("free.docx");
  });

  it("nouveaux kinds : convention et note d'honoraires avec période", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(docxResponse(null));
    await exportCaseDocx("c1", { kind: "convention" });
    await exportCaseDocx("c1", { kind: "note_honoraires", from: "2026-11-01", to: "2026-11-30" });
    expect((fetchMock.mock.calls[0]![1] as RequestInit).body).toBe(JSON.stringify({ kind: "convention" }));
    expect((fetchMock.mock.calls[1]![1] as RequestInit).body).toBe(
      JSON.stringify({ kind: "note_honoraires", from: "2026-11-01", to: "2026-11-30" }),
    );
  });

  it("réponse 400 : le message du serveur est conservé dans ApiError.serverMessage", async () => {
    const res = {
      ...docxResponse(null, 400),
      json: () => Promise.resolve({ error: { type: "invalid_request_error", message: "Aucun temps facturable sur cette période." } }),
    } as Response;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(res);
    await expect(exportCaseDocx("c1", { kind: "note_honoraires", from: "a", to: "b" })).rejects.toMatchObject({
      status: 400,
      serverMessage: "Aucun temps facturable sur cette période.",
    });
  });

  it("réponse en erreur → ApiError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(docxResponse(null, 400));
    await expect(exportCaseDocx("c1", { kind: "conclusions" })).rejects.toMatchObject({ status: 400 });
  });
});
