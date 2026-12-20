import { describe, expect, it } from "vitest";
// @ts-expect-error — .mjs import in vitest
import {
  rewriteDocumentRuntimeSymlinkTarget,
  shouldCopyDocumentRuntimePath,
} from "../scripts/prepare-document-runtime.mjs";

describe("document runtime packaging rules", () => {
  it("keeps Docling and MarkItDown runtime entrypoints", () => {
    expect(shouldCopyDocumentRuntimePath("bin/docling")).toBe(true);
    expect(shouldCopyDocumentRuntimePath("bin/markitdown")).toBe(true);
  });

  it("keeps Python library files", () => {
    expect(shouldCopyDocumentRuntimePath("lib/python3.12/site-packages/docling/main.py")).toBe(true);
    expect(shouldCopyDocumentRuntimePath("lib/python3.12/site-packages/markitdown/convert.py")).toBe(true);
  });

  it("rejects .env files", () => {
    expect(shouldCopyDocumentRuntimePath(".env")).toBe(false);
  });

  it("rejects pycache directories", () => {
    expect(shouldCopyDocumentRuntimePath("__pycache__/x.pyc")).toBe(false);
    expect(shouldCopyDocumentRuntimePath("lib/__pycache__/mod.pyc")).toBe(false);
  });

  it("rejects test directories and files", () => {
    expect(shouldCopyDocumentRuntimePath("tests/test_parser.py")).toBe(false);
    expect(shouldCopyDocumentRuntimePath("test_something.py")).toBe(false);
  });

  it("keeps runtime modules that happen to use test-prefixed names", () => {
    expect(shouldCopyDocumentRuntimePath("lib/python3.12/site-packages/torch/_inductor/test_operators.py")).toBe(true);
  });

  it("rejects cache directories", () => {
    expect(shouldCopyDocumentRuntimePath("cache/model.bin")).toBe(false);
  });

  it("rejects temporary and log files", () => {
    expect(shouldCopyDocumentRuntimePath("output.tmp")).toBe(false);
    expect(shouldCopyDocumentRuntimePath("debug.log")).toBe(false);
  });

  it("rewrites absolute symlinks that point inside the document runtime", () => {
    expect(
      rewriteDocumentRuntimeSymlinkTarget(
        "/repo/packages/desktop/resources/document-tools/python-install/cpython-3.12.13-macos-aarch64-none",
        "/repo/packages/desktop/resources/document-tools",
        "/repo/packages/desktop/dist-runtime/document-tools",
        "/repo/packages/desktop/dist-runtime/document-tools/python-install/cpython-3.12-macos-aarch64-none",
      ),
    ).toBe("cpython-3.12.13-macos-aarch64-none");
  });

  it("keeps external absolute symlinks unchanged", () => {
    expect(
      rewriteDocumentRuntimeSymlinkTarget(
        "/opt/shared/bin/tool",
        "/repo/packages/desktop/resources/document-tools",
        "/repo/packages/desktop/dist-runtime/document-tools",
        "/repo/packages/desktop/dist-runtime/document-tools/bin/tool",
      ),
    ).toBe("/opt/shared/bin/tool");
  });
});
