import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { resolveSqliteVecEnv } from "../electron/sqlite-vec-env";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vec-env-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("resolveSqliteVecEnv", () => {
  it("packaged: résout le .dylib darwin-arm64 sous resourcesPath", () => {
    const resourcesPath = join(dir, "Resources");
    const platformDir = join(resourcesPath, "sqlite-vec", "darwin-arm64");
    mkdirSync(platformDir, { recursive: true });
    const file = join(platformDir, "vec0.dylib");
    writeFileSync(file, "binary");

    const out = resolveSqliteVecEnv({
      isPackaged: true,
      resourcesPath,
      desktopRoot: "/unused",
      platformArch: "darwin-arm64",
      env: {},
    });
    expect(out.PRAXIA_SQLITE_VEC_PATH).toBe(file);
  });

  it("dev: résout sous desktopRoot/resources", () => {
    const desktopRoot = dir;
    const platformDir = join(desktopRoot, "resources", "sqlite-vec", "darwin-arm64");
    mkdirSync(platformDir, { recursive: true });
    const file = join(platformDir, "vec0.dylib");
    writeFileSync(file, "binary");

    const out = resolveSqliteVecEnv({
      isPackaged: false,
      resourcesPath: "/unused",
      desktopRoot,
      platformArch: "darwin-arm64",
      env: {},
    });
    expect(out.PRAXIA_SQLITE_VEC_PATH).toBe(file);
  });

  it("override par env respecté", () => {
    const out = resolveSqliteVecEnv({
      isPackaged: true,
      resourcesPath: dir,
      desktopRoot: "/unused",
      platformArch: "darwin-arm64",
      env: { PRAXIA_SQLITE_VEC_PATH: "/custom/vec0.dylib" },
    });
    expect(out.PRAXIA_SQLITE_VEC_PATH).toBe("/custom/vec0.dylib");
  });

  it("fichier absent → {} (dégradation : pas de dense)", () => {
    const out = resolveSqliteVecEnv({
      isPackaged: true,
      resourcesPath: join(dir, "Resources"),
      desktopRoot: "/unused",
      platformArch: "darwin-arm64",
      env: {},
    });
    expect(out).toEqual({});
  });
});
