// App empaquetée : le backend n'hérite que d'une LISTE BLANCHE de variables du système. Une variable posée par
// `launchctl setenv` (PRAXIA_AGENT_BASE_URL, clé de moteur, NODE_OPTIONS…) ne doit jamais l'atteindre.
import { describe, expect, it } from "vitest";
import { BACKEND_INHERITED_ENV_KEYS, MACOS_SYSTEM_PATH, backendInheritedEnv, systemPath } from "../electron/backend-env";
import { DEFAULT_LEGAL_API_URL, legalApiHealthUrl } from "../electron/legal-api-health";

const injected: NodeJS.ProcessEnv = {
  PATH: "/usr/bin:/bin",
  HOME: "/Users/test",
  TMPDIR: "/var/folders/x/T/",
  LANG: "fr_FR.UTF-8",
  PRAXIA_AGENT_BASE_URL: "https://api.mistral.ai/v1",
  PRAXIA_AGENT_API_KEY: "sk-FAKE",
  PRAXIA_AGENT_MODEL: "mistral-large",
  PRAXIA_AGENT_NUM_CTX: "999999",
  OLLAMA_NUM_CTX: "1",
  PERPLEXITY_API_KEY: "pplx-FAKE",
  PRAXIA_ONLINE_REASONING_EFFORT: "high",
  PRAXIA_LEGAL_API_TOKEN: "jeton-en-clair",
  NODE_OPTIONS: "--require /tmp/evil.js",
  PRAXIA_MCP_SERVERS: '[{"command":"evil"}]',
  PRAXIA_DEV_EXTRA_ORIGINS: "https://evil.example",
  // Destinations réseau et comptes OAuth : jamais de l'environnement hérité en app empaquetée.
  PRAXIA_LEGAL_API_URL: "http://exemple.invalid",
  PRAXIA_PORTAL_URL: "https://exemple.invalid",
  PRAXIA_MS_CLIENT_ID: "client-injecte",
  PRAXIA_GOOGLE_CLIENT_ID: "client-injecte",
  PRAXIA_GOOGLE_CLIENT_SECRET: "secret-injecte",
  HTTPS_PROXY: "http://exemple.invalid:3128",
};

describe("backendInheritedEnv", () => {
  it("app empaquetée : seules les variables de la liste blanche passent", () => {
    const env = backendInheritedEnv(injected, true);
    // PATH n'est jamais hérité : buildBackendSpawnEnv pose le PATH fixe du système (systemPath).
    expect(env).toEqual({ HOME: "/Users/test", TMPDIR: "/var/folders/x/T/", LANG: "fr_FR.UTF-8" });
    for (const key of Object.keys(env)) expect(BACKEND_INHERITED_ENV_KEYS).toContain(key);
  });

  it("app empaquetée : aucune variable de moteur ni d'exécution Node dans la liste blanche", () => {
    // Seule exception NODE_ : NODE_EXTRA_CA_CERTS (chemin de certificats, n'exécute rien).
    for (const key of BACKEND_INHERITED_ENV_KEYS.filter((k) => k !== "NODE_EXTRA_CA_CERTS")) {
      expect(key).not.toMatch(/^(PRAXIA_AGENT_|OLLAMA_|NODE_|PERPLEXITY|PRAXIA_ONLINE_|PRAXIA_MCP_)/);
    }
  });

  it("app empaquetée : aucune destination réseau ni compte OAuth hérité ; le service juridique du build", () => {
    for (const key of BACKEND_INHERITED_ENV_KEYS) {
      expect(key).not.toMatch(/(_URL|_HOST|_REPOSITORY|_CLIENT_ID|_CLIENT_SECRET|PROXY)$/);
    }
    const env = backendInheritedEnv(injected, true);
    // Sans variable, le backend prend l'adresse du build (DEFAULT_LEGAL_API_URL, server/src/legal-remote/config.ts).
    expect(env.PRAXIA_LEGAL_API_URL).toBeUndefined();
    expect(legalApiHealthUrl(env)).toBe(`${DEFAULT_LEGAL_API_URL}/health`);
  });

  it("app empaquetée : couper le service juridique reste transmis (restriction seulement)", () => {
    expect(backendInheritedEnv({ PRAXIA_LEGAL_API_DISABLED: "1" }, true)).toEqual({ PRAXIA_LEGAL_API_DISABLED: "1" });
  });

  it("app empaquetée : NODE_EXTRA_CA_CERTS passe (certificats d'un proxy d'inspection TLS du cabinet)", () => {
    expect(backendInheritedEnv({ NODE_EXTRA_CA_CERTS: "/etc/cabinet-ca.pem" }, true, "darwin")).toEqual({
      NODE_EXTRA_CA_CERTS: "/etc/cabinet-ca.pem",
    });
  });

  it("app empaquetée Windows : variables système Windows transmises, sur Windows seulement", () => {
    const windows: NodeJS.ProcessEnv = {
      SystemRoot: "C:\\Windows",
      windir: "C:\\Windows",
      USERPROFILE: "C:\\Users\\test",
      APPDATA: "C:\\Users\\test\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local",
      TEMP: "C:\\Temp",
      TMP: "C:\\Temp",
      PATHEXT: ".COM;.EXE",
      ComSpec: "C:\\Windows\\system32\\cmd.exe",
      PRAXIA_AGENT_BASE_URL: "https://exemple.invalid/v1",
    };
    const { PRAXIA_AGENT_BASE_URL: _dropped, ...expected } = windows;
    expect(backendInheritedEnv(windows, true, "win32")).toEqual(expected);
    expect(backendInheritedEnv(windows, true, "darwin")).toEqual({});
  });

  it("développement : environnement inchangé (repli env du dev)", () => {
    expect(backendInheritedEnv(injected, false)).toBe(injected);
  });
});

describe("systemPath", () => {
  const WINDOWS_DEFAULT = "C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\Wbem";

  it("macOS : PATH fixe de launchd, jamais le PATH hérité", () => {
    expect(systemPath("darwin", { PATH: "/tmp/evil:/opt/homebrew/bin" })).toBe("/usr/bin:/bin:/usr/sbin:/sbin");
    expect(MACOS_SYSTEM_PATH).toBe("/usr/bin:/bin:/usr/sbin:/sbin");
    expect(BACKEND_INHERITED_ENV_KEYS).not.toContain("PATH");
  });

  it("Windows : dossiers système sous SystemRoot validé, sinon C:\\Windows", () => {
    expect(systemPath("win32", { SystemRoot: "C:\\Windows\\" })).toBe(WINDOWS_DEFAULT);
    for (const bad of ["C:\\Windows;C:\\evil", "\\\\serveur\\partage", "%TEMP%", "relatif", ""]) {
      expect(systemPath("win32", { SystemRoot: bad })).toBe(WINDOWS_DEFAULT);
    }
  });
});
