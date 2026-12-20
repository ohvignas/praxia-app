import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadBlob } from "../download";

afterEach(() => vi.restoreAllMocks());

describe("downloadBlob", () => {
  it("crée un lien temporaire avec le nom de fichier, clique, puis le retire", () => {
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    downloadBlob(new Blob(["PK"]), "AFF-1-conclusions-2026-11-14.docx");
    expect(click).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(document.querySelector("a[download]")).toBeNull();
  });
});
