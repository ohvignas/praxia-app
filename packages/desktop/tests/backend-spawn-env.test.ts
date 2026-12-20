// Environnement FINAL passé à `spawn` du backend : égalité EXACTE (clés ET valeurs) avec un environnement hérité piégé.
// App empaquetée : liste blanche du système, PATH fixe, valeurs posées par le principal, outils de documents et
// sqlite-vec des seules ressources embarquées, clé publique des packs du seul fichier embarqué.
/* eslint-disable security/detect-non-literal-fs-filename -- fixtures de ressources isolées. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { backendSecretsEnv } from "../electron/backend-secrets";
import {
  backendOauthEnv,
  buildBackendSpawnEnv,
  type BackendExplicitValues,
} from "../electron/backend-spawn-env";
import { resolveLegalPackRepositoryConfig } from "../electron/legal-pack-repository-config";

let resourcesPath = "";
let winResourcesPath = "";
beforeEach(() => {
  resourcesPath = mkdtempSync(path.join(tmpdir(), "praxia-spawn-env-"));
  mkdirSync(path.join(resourcesPath, "document-tools", "bin"), { recursive: true });
  for (const tool of ["docling", "markitdown", "pdftotext"]) {
    writeFileSync(path.join(resourcesPath, "document-tools", "bin", tool), "#!/bin/sh\n");
  }
  mkdirSync(path.join(resourcesPath, "sqlite-vec", "darwin-arm64"), { recursive: true });
  writeFileSync(path.join(resourcesPath, "sqlite-vec", "darwin-arm64", "vec0.dylib"), "binary");
  mkdirSync(path.join(resourcesPath, "legal-packs"), { recursive: true });
  writeFileSync(path.join(resourcesPath, "legal-packs", "repository-url.txt"), "https://packs.build.test\n");
  writeFileSync(path.join(resourcesPath, "legal-packs", "public-key.pem"), "cle-embarquee\n");

  winResourcesPath = mkdtempSync(path.join(tmpdir(), "praxia-spawn-env-win-"));
  mkdirSync(path.join(winResourcesPath, "sqlite-vec", "win32-x64"), { recursive: true });
  writeFileSync(path.join(winResourcesPath, "sqlite-vec", "win32-x64", "vec0.dll"), "binary");
});
afterEach(() => {
  rmSync(resourcesPath, { recursive: true, force: true });
  rmSync(winResourcesPath, { recursive: true, force: true });
});

/** Environnement hérité piégé : tout ce qu'un `launchctl setenv` ou un profil de shell pourrait poser. */
const trapped: NodeJS.ProcessEnv = {
  // Système (transmis)
  HOME: "/Users/test",
  TMPDIR: "/var/folders/x/T/",
  USER: "test",
  LANG: "fr_FR.UTF-8",
  NODE_EXTRA_CA_CERTS: "/etc/cabinet-ca.pem",
  PRAXIA_LEGAL_API_DISABLED: "1",
  // Exécutables : PATH hérité, outils et extension désignés par variable
  PATH: "/tmp/evil/bin:/opt/homebrew/bin:/usr/bin:/bin",
  PRAXIA_DOCLING_BIN: "/tmp/evil/docling",
  PRAXIA_MARKITDOWN_BIN: "/tmp/evil/markitdown",
  PRAXIA_PDFTOTEXT_BIN: "/tmp/evil/pdftotext",
  PRAXIA_PDFTOPPM_BIN: "/tmp/evil/pdftoppm",
  PRAXIA_TESSERACT_BIN: "/tmp/evil/tesseract",
  PRAXIA_SQLITE_VEC_PATH: "/tmp/evil/vec0.dylib",
  // Chargement de code
  NODE_OPTIONS: "--require /tmp/evil.js",
  NODE_PATH: "/tmp/evil/node_modules",
  DYLD_INSERT_LIBRARIES: "/tmp/evil/inject.dylib",
  DYLD_LIBRARY_PATH: "/tmp/evil/lib",
  ELECTRON_RUN_AS_NODE: "0",
  // Authenticité des packs juridiques
  PRAXIA_LEGAL_PACK_PUBLIC_KEY: "-----BEGIN PUBLIC KEY-----\\ncle-injectee\\n-----END PUBLIC KEY-----",
  // Destinations réseau, comptes OAuth, proxys
  PRAXIA_LEGAL_API_URL: "http://exemple.invalid",
  PRAXIA_PORTAL_URL: "https://exemple.invalid",
  PRAXIA_PREMIUM_LLM_URL: "https://exemple.invalid/llm",
  PRAXIA_LEGAL_PACK_REPOSITORY: "https://exemple.invalid/packs",
  PRAXIA_GOOGLE_CLIENT_ID: "client-injecte",
  PRAXIA_GOOGLE_CLIENT_SECRET: "secret-injecte",
  PRAXIA_MS_CLIENT_ID: "client-injecte",
  HTTPS_PROXY: "http://exemple.invalid:3128",
  // Moteur, clés, jetons, connecteurs
  PRAXIA_AGENT_BASE_URL: "https://exemple.invalid/v1",
  PRAXIA_AGENT_API_KEY: "sk-FAKE",
  OLLAMA_HOST: "0.0.0.0:11434",
  PRAXIA_LEGAL_API_TOKEN: "jeton-en-clair",
  PRAXIA_DB_KEY: "cle-injectee",
  PRAXIA_MCP_SERVERS: '[{"command":"evil"}]',
  PRAXIA_MIGRATION_CONSENT: "granted",
  VARIABLE_HORS_LISTE: "x",
};

const values = (legalPackPublicKey: string | undefined): BackendExplicitValues => ({
  port: 4321,
  realOllamaUrl: "http://127.0.0.1:11434",
  llmBaseUrl: "http://127.0.0.1:11434",
  embedModel: "bge-m3",
  chatModel: "gemma3:4b",
  chatModelFile: "/u/chat-model.json",
  premiumLlmSettingsFile: "",
  bakedOauth: { PRAXIA_GOOGLE_CLIENT_ID: "g-build", PRAXIA_MS_CLIENT_ID: "ms-build" },
  migrationConsent: "",
  secretsEnv: backendSecretsEnv(),
  dataDir: "/u/data",
  legalJurisdiction: "fr",
  ...(legalPackPublicKey ? { legalPackPublicKey } : {}),
  mcpServersJson: "[]",
  mcpExternalAccessFile: "/u/mcp-access.json",
  linkHostStateFile: "/u/link-host.json",
  onlinePendingClearFile: "/u/online-provider-pending-clear.json",
});

/** Valeurs posées par le principal, communes à toutes les plateformes. */
const explicitExpected = (legalPackPublicKey: string) => ({
  PORT: "4321",
  HOST: "127.0.0.1",
  ELECTRON_RUN_AS_NODE: "1",
  OLLAMA_BASE_PATH: "http://127.0.0.1:11434",
  OLLAMA_BASE_URL: "http://127.0.0.1:11434",
  OLLAMA_EMBED_MODEL: "bge-m3",
  OLLAMA_CHAT_MODEL: "gemma3:4b",
  PRAXIA_AGENT_MODEL: "gemma3:4b",
  PRAXIA_CHAT_MODEL_FILE: "/u/chat-model.json",
  PRAXIA_PREMIUM_LLM_SETTINGS_FILE: "",
  PRAXIA_ENABLE_REAL_SECURITY: "true",
  PRAXIA_MIGRATION_CONSENT: "",
  PRAXIA_SECRETS_SOURCE: "ipc",
  PRAXIA_DATA_DIR: "/u/data",
  PRAXIA_LEGAL_JURISDICTION: "fr",
  PRAXIA_LEGAL_PACK_PUBLIC_KEY: legalPackPublicKey,
  PRAXIA_MCP_SERVERS: "[]",
  PRAXIA_MCP_EXTERNAL_ACCESS_FILE: "/u/mcp-access.json",
  PRAXIA_LINK_HOST_STATE_FILE: "/u/link-host.json",
  PRAXIA_ONLINE_PENDING_CLEAR_FILE: "/u/online-provider-pending-clear.json",
});

/** Clé publique telle que main.ts la calcule (même résolveur, même environnement hérité piégé). */
const packagedPublicKey = () =>
  resolveLegalPackRepositoryConfig({ env: trapped, isPackaged: true, resourcesPath, electronDir: "/missing" })
    ?.signaturePublicKey;

describe("buildBackendSpawnEnv — environnement final exact", () => {
  it("app empaquetée macOS : exactement la liste blanche, le PATH fixe et les valeurs du principal", () => {
    const key = packagedPublicKey();
    expect(key).toBe("cle-embarquee");
    const env = buildBackendSpawnEnv({
      env: trapped,
      isPackaged: true,
      platform: "darwin",
      platformArch: "darwin-arm64",
      resourcesPath,
      desktopRoot: "/missing",
      values: values(key),
    });
    expect(env).toStrictEqual({
      HOME: "/Users/test",
      TMPDIR: "/var/folders/x/T/",
      USER: "test",
      LANG: "fr_FR.UTF-8",
      NODE_EXTRA_CA_CERTS: "/etc/cabinet-ca.pem",
      PRAXIA_LEGAL_API_DISABLED: "1",
      PRAXIA_LEGAL_API_TOKEN_SOURCE: "ipc",
      ...explicitExpected("cle-embarquee"),
      PRAXIA_STRICT_CORS: "1",
      PRAXIA_GOOGLE_CLIENT_ID: "g-build",
      PRAXIA_MS_CLIENT_ID: "ms-build",
      PRAXIA_DOCLING_BIN: path.join(resourcesPath, "document-tools", "bin", "docling"),
      PRAXIA_MARKITDOWN_BIN: path.join(resourcesPath, "document-tools", "bin", "markitdown"),
      PRAXIA_PDFTOTEXT_BIN: path.join(resourcesPath, "document-tools", "bin", "pdftotext"),
      PRAXIA_SQLITE_VEC_PATH: path.join(resourcesPath, "sqlite-vec", "darwin-arm64", "vec0.dylib"),
      PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
    });
  });

  it("app empaquetée Windows (simulé) : variables système Windows, PATH fixe du dossier système", () => {
    const windowsTrapped: NodeJS.ProcessEnv = {
      ...trapped,
      SystemRoot: "D:\\Windows",
      windir: "D:\\Windows",
      USERPROFILE: "C:\\Users\\test",
      APPDATA: "C:\\Users\\test\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local",
      TEMP: "C:\\Temp",
      TMP: "C:\\Temp",
      PATHEXT: ".COM;.EXE",
      ComSpec: "D:\\Windows\\system32\\cmd.exe",
      PATH: "C:\\evil;D:\\Windows\\System32",
    };
    const env = buildBackendSpawnEnv({
      env: windowsTrapped,
      isPackaged: true,
      platform: "win32",
      platformArch: "win32-x64",
      resourcesPath: winResourcesPath,
      desktopRoot: "/missing",
      values: values("cle-embarquee"),
    });
    expect(env).toStrictEqual({
      HOME: "/Users/test",
      TMPDIR: "/var/folders/x/T/",
      USER: "test",
      LANG: "fr_FR.UTF-8",
      NODE_EXTRA_CA_CERTS: "/etc/cabinet-ca.pem",
      PRAXIA_LEGAL_API_DISABLED: "1",
      SystemRoot: "D:\\Windows",
      windir: "D:\\Windows",
      USERPROFILE: "C:\\Users\\test",
      APPDATA: "C:\\Users\\test\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local",
      TEMP: "C:\\Temp",
      TMP: "C:\\Temp",
      PATHEXT: ".COM;.EXE",
      ComSpec: "D:\\Windows\\system32\\cmd.exe",
      PRAXIA_LEGAL_API_TOKEN_SOURCE: "ipc",
      ...explicitExpected("cle-embarquee"),
      PRAXIA_STRICT_CORS: "1",
      PRAXIA_GOOGLE_CLIENT_ID: "g-build",
      PRAXIA_MS_CLIENT_ID: "ms-build",
      PRAXIA_SQLITE_VEC_PATH: path.join(winResourcesPath, "sqlite-vec", "win32-x64", "vec0.dll"),
      PATH: "D:\\Windows\\System32;D:\\Windows;D:\\Windows\\System32\\Wbem",
    });
  });

  it("app empaquetée Windows : un SystemRoot hérité invalide retombe sur C:\\Windows", () => {
    const env = buildBackendSpawnEnv({
      env: { SystemRoot: "C:\\evil;C:\\autre" },
      isPackaged: true,
      platform: "win32",
      platformArch: "win32-x64",
      resourcesPath: winResourcesPath,
      desktopRoot: "/missing",
      values: values(undefined),
    });
    expect(env.PATH).toBe("C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\Wbem");
  });

  it("app empaquetée : sans clé embarquée, aucune clé publique (la clé héritée n'est jamais reprise)", () => {
    const env = buildBackendSpawnEnv({
      env: trapped,
      isPackaged: true,
      platform: "darwin",
      platformArch: "darwin-arm64",
      resourcesPath,
      desktopRoot: "/missing",
      values: values(undefined),
    });
    expect(env.PRAXIA_LEGAL_PACK_PUBLIC_KEY).toBeUndefined();
  });

  it("développement : environnement hérité inchangé, surcharges par variable possibles, valeurs du principal par-dessus", () => {
    const env = buildBackendSpawnEnv({
      env: trapped,
      isPackaged: false,
      platform: "darwin",
      platformArch: "darwin-arm64",
      resourcesPath,
      desktopRoot: "/missing",
      values: values("cle-dev"),
    });
    const { PRAXIA_DB_KEY: _secretRemoved, ...inheritedWithoutSecret } = trapped;
    expect(env).toStrictEqual({
      ...inheritedWithoutSecret,
      ...explicitExpected("cle-dev"),
      // Le jeton en clair reste possible en dev (legalApiTokenEnv ne change rien hors app construite).
      PRAXIA_DOCLING_BIN: "/tmp/evil/docling",
      PRAXIA_MARKITDOWN_BIN: "/tmp/evil/markitdown",
      PRAXIA_PDFTOTEXT_BIN: "/tmp/evil/pdftotext",
      PRAXIA_SQLITE_VEC_PATH: "/tmp/evil/vec0.dylib",
    });
  });
});

describe("backendOauthEnv", () => {
  it("app empaquetée : identifiants OAuth du build seulement, jamais de secret", () => {
    expect(backendOauthEnv(true, { PRAXIA_MS_CLIENT_ID: "ms-build", PRAXIA_GOOGLE_CLIENT_ID: "g-build" })).toEqual({
      PRAXIA_MS_CLIENT_ID: "ms-build",
      PRAXIA_GOOGLE_CLIENT_ID: "g-build",
    });
    expect(backendOauthEnv(true, { PRAXIA_GOOGLE_CLIENT_SECRET: "s" } as Record<string, string>)).toEqual({});
    expect(backendOauthEnv(true, {})).toEqual({});
  });

  it("développement : rien (l'environnement du dev est déjà transmis)", () => {
    expect(backendOauthEnv(false, { PRAXIA_MS_CLIENT_ID: "ms-build" })).toEqual({});
  });
});
