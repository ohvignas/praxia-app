import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { resolveDocumentRuntimeEnv } from "../electron/document-runtime-env";

describe("resolveDocumentRuntimeEnv", () => {
  it("uses explicit environment overrides first", () => {
    const env = resolveDocumentRuntimeEnv({
      isPackaged: false,
      resourcesPath: "/packaged",
      desktopRoot: "/desktop",
      env: {
        PRAXIA_DOCLING_BIN: "/custom/docling",
      },
    });

    expect(env.PRAXIA_DOCLING_BIN).toBe("/custom/docling");
  });

  it("resolves generated document tools in development", async () => {
    const root = await mkdtemp(join(tmpdir(), "praxia-document-runtime-env-"));
    const bin = join(root, "resources", "document-tools", "bin");
    try {
      await mkdir(bin, { recursive: true });
      await writeFile(join(bin, "docling"), "");

      const env = resolveDocumentRuntimeEnv({
        isPackaged: false,
        resourcesPath: "/packaged",
        desktopRoot: root,
        env: {},
      });

      expect(env.PRAXIA_DOCLING_BIN).toBe(join(bin, "docling"));
      expect(env.PRAXIA_MARKITDOWN_BIN).toBeUndefined();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("resolves packaged document tools from Electron resources", async () => {
    const root = await mkdtemp(join(tmpdir(), "praxia-packaged-document-runtime-env-"));
    const bin = join(root, "document-tools", "bin");
    try {
      await mkdir(bin, { recursive: true });
      await writeFile(join(bin, "markitdown"), "");

      const env = resolveDocumentRuntimeEnv({
        isPackaged: true,
        resourcesPath: root,
        desktopRoot: "/desktop",
        env: {},
      });

      expect(env.PRAXIA_MARKITDOWN_BIN).toBe(join(bin, "markitdown"));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
