/* eslint-disable security/detect-non-literal-fs-filename -- Tests create isolated Electron resource fixtures. */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { isHttpsOrLocalhost, resolveLegalPackRepositoryConfig } from "../electron/legal-pack-repository-config";

let dir = "";

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
});

describe("legal pack repository config", () => {
  it("développement : les variables d'environnement passent en premier (essais locaux)", () => {
    const config = resolveLegalPackRepositoryConfig({
      env: {
        PRAXIA_LEGAL_PACK_REPOSITORY: "https://packs.example.test",
        PRAXIA_LEGAL_PACK_PUBLIC_KEY: "-----BEGIN PUBLIC KEY-----\\nabc\\n-----END PUBLIC KEY-----",
      },
      isPackaged: false,
      resourcesPath: "/missing",
      electronDir: "/missing/dist-electron",
    });

    expect(config).toEqual({
      repositoryBaseUrl: "https://packs.example.test",
      signaturePublicKey: "-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----",
    });
  });

  it("app empaquetée : une clé publique ou un dépôt hérités de l'environnement sont ignorés, seul l'embarqué vaut", () => {
    dir = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-config-"));
    const legalPacksRoot = path.join(dir, "legal-packs");
    mkdirSync(legalPacksRoot, { recursive: true });
    writeFileSync(path.join(legalPacksRoot, "repository-url.txt"), "https://packs.build.test\n");
    writeFileSync(path.join(legalPacksRoot, "public-key.pem"), "cle-embarquee\n");
    const injected = {
      PRAXIA_LEGAL_PACK_REPOSITORY: "https://packs.exemple.invalid",
      PRAXIA_LEGAL_PACK_PUBLIC_KEY: "-----BEGIN PUBLIC KEY-----\\ncle-injectee\\n-----END PUBLIC KEY-----",
    };
    expect(
      resolveLegalPackRepositoryConfig({ env: injected, isPackaged: true, resourcesPath: dir, electronDir: "/missing" }),
    ).toEqual({ repositoryBaseUrl: "https://packs.build.test", signaturePublicKey: "cle-embarquee" });
  });

  it("app empaquetée : sans clé embarquée, une clé héritée ne suffit pas (aucun dépôt configuré)", () => {
    dir = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-config-"));
    const legalPacksRoot = path.join(dir, "legal-packs");
    mkdirSync(legalPacksRoot, { recursive: true });
    writeFileSync(path.join(legalPacksRoot, "repository-url.txt"), "https://packs.build.test\n");
    expect(
      resolveLegalPackRepositoryConfig({
        env: { PRAXIA_LEGAL_PACK_PUBLIC_KEY: "cle-injectee" },
        isPackaged: true,
        resourcesPath: dir,
        electronDir: "/missing",
      }),
    ).toBeNull();
  });

  it("loads the bundled repository URL and public key in packaged builds", () => {
    dir = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-config-"));
    const legalPacksRoot = path.join(dir, "legal-packs");
    mkdirSync(legalPacksRoot, { recursive: true });
    writeFileSync(path.join(legalPacksRoot, "repository-url.txt"), "https://packs.praxia.local\n");
    writeFileSync(path.join(legalPacksRoot, "public-key.pem"), "public-key\n");

    expect(
      resolveLegalPackRepositoryConfig({
        env: {},
        isPackaged: true,
        resourcesPath: dir,
        electronDir: "/missing/dist-electron",
      }),
    ).toEqual({
      repositoryBaseUrl: "https://packs.praxia.local",
      signaturePublicKey: "public-key",
    });
  });

  it("reads the packaged legal pack repository URL from desktop resources", () => {
    dir = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-config-"));
    const legalPacksRoot = path.join(dir, "legal-packs");
    mkdirSync(legalPacksRoot, { recursive: true });
    writeFileSync(path.join(legalPacksRoot, "repository-url.txt"), "https://app.praxia.test/packs\n");
    writeFileSync(path.join(legalPacksRoot, "public-key.pem"), "public-key\n");

    expect(
      resolveLegalPackRepositoryConfig({
        env: {},
        isPackaged: true,
        resourcesPath: dir,
        electronDir: "/missing/dist-electron",
      }),
    ).toEqual({
      repositoryBaseUrl: "https://app.praxia.test/packs",
      signaturePublicKey: "public-key",
    });
  });

  it("returns null until both repository URL and public key are configured", () => {
    dir = mkdtempSync(path.join(tmpdir(), "praxia-legal-packs-config-"));
    const legalPacksRoot = path.join(dir, "legal-packs");
    mkdirSync(legalPacksRoot, { recursive: true });
    writeFileSync(path.join(legalPacksRoot, "public-key.pem"), "public-key\n");

    expect(
      resolveLegalPackRepositoryConfig({
        env: {},
        isPackaged: true,
        resourcesPath: dir,
        electronDir: "/missing/dist-electron",
      }),
    ).toBeNull();
  });

  it("rejects a http:// repositoryBaseUrl (would leak Bearer token)", () => {
    expect(
      resolveLegalPackRepositoryConfig({
        env: {
          PRAXIA_LEGAL_PACK_REPOSITORY: "http://evil.example.com/packs",
          PRAXIA_LEGAL_PACK_PUBLIC_KEY: "-----BEGIN PUBLIC KEY-----\\nabc\\n-----END PUBLIC KEY-----",
        },
        isPackaged: false,
        resourcesPath: "/missing",
        electronDir: "/missing/dist-electron",
      }),
    ).toBeNull();
  });

  it("accepts http://localhost as repositoryBaseUrl (local dev/tests)", () => {
    expect(
      resolveLegalPackRepositoryConfig({
        env: {
          PRAXIA_LEGAL_PACK_REPOSITORY: "http://localhost:3000/packs",
          PRAXIA_LEGAL_PACK_PUBLIC_KEY: "-----BEGIN PUBLIC KEY-----\\nabc\\n-----END PUBLIC KEY-----",
        },
        isPackaged: false,
        resourcesPath: "/missing",
        electronDir: "/missing/dist-electron",
      }),
    ).toEqual({
      repositoryBaseUrl: "http://localhost:3000/packs",
      signaturePublicKey: "-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----",
    });
  });

  it("release helper rejects unsafe repository URLs before writing desktop resources", () => {
    const repoRoot = path.resolve(__dirname, "../../..");
    const helper = path.join(repoRoot, "scripts/release/write-legal-repository-url.sh");

    for (const url of [
      "http://app.praxia.test/packs",
      "https://app.praxia.test?token=/packs",
      "https://app.praxia.test/#/packs",
      "https://user@app.praxia.test/packs",
      "https://app.praxia.test/%2f/packs",
      "https://app.praxia.test/%252f/packs",
      "https://app.praxia.test/%5c/packs",
    ]) {
      const result = spawnSync(helper, [url], { cwd: repoRoot, encoding: "utf8" });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("repository URL must match https://*/packs");
    }
  });
});

describe("isHttpsOrLocalhost", () => {
  it("accepts https:// URLs", () => {
    expect(isHttpsOrLocalhost("https://packs.example.com/packs")).toBe(true);
    expect(isHttpsOrLocalhost("https://praxia.illith.com")).toBe(true);
  });

  it("rejects http:// pointing to a remote host", () => {
    expect(isHttpsOrLocalhost("http://packs.example.com/packs")).toBe(false);
    expect(isHttpsOrLocalhost("http://evil.com")).toBe(false);
  });

  it("accepts http://localhost (local dev)", () => {
    expect(isHttpsOrLocalhost("http://localhost")).toBe(true);
    expect(isHttpsOrLocalhost("http://localhost:3000/packs")).toBe(true);
  });

  it("accepts http://127.0.0.1 (local dev)", () => {
    expect(isHttpsOrLocalhost("http://127.0.0.1")).toBe(true);
    expect(isHttpsOrLocalhost("http://127.0.0.1:8080")).toBe(true);
  });

  it("returns false for invalid URLs", () => {
    expect(isHttpsOrLocalhost("not-a-url")).toBe(false);
    expect(isHttpsOrLocalhost("")).toBe(false);
  });

  it("rejects non-http/https schemes", () => {
    expect(isHttpsOrLocalhost("ftp://example.com")).toBe(false);
    expect(isHttpsOrLocalhost("file:///etc/passwd")).toBe(false);
  });
});
