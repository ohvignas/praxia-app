// App empaquetée : aucune destination réseau ne vient de l'environnement hérité (`launchctl setenv`, profil du shell).
// Le service juridique, le portail (licence, jetons, comptes), le proxy Premium et le dépôt des packs gardent l'adresse
// du build. Développement : l'environnement reste lu (essais locaux).
/* eslint-disable security/detect-non-literal-fs-filename -- fixtures de ressources isolées. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_LEGAL_API_URL, legalApiHealthUrl } from "../electron/legal-api-health";
import { resolveLegalPackRepositoryConfig } from "../electron/legal-pack-repository-config";
import {
  INHERITED_DESTINATION_ENV_KEYS,
  PORTAL_DEFAULT_URL,
  destinationEnv,
  oauthClientId,
  resolvePortalUrl,
  resolvePremiumLlmUrl,
} from "../electron/network-destinations";

const injected: NodeJS.ProcessEnv = {
  PATH: "/usr/bin:/bin",
  PRAXIA_LEGAL_API_URL: "http://127.0.0.1:9",
  PRAXIA_PORTAL_URL: "https://exemple.invalid",
  PRAXIA_PREMIUM_LLM_URL: "https://premium.exemple.invalid",
  PRAXIA_LEGAL_PACK_REPOSITORY: "https://packs.exemple.invalid/packs",
};

let dir = "";
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
});

describe("destinationEnv", () => {
  it("app empaquetée : les variables de destination héritées sont retirées, le reste est gardé", () => {
    const env = destinationEnv({ ...injected, PRAXIA_LEGAL_API_DISABLED: "1" }, true);
    for (const key of INHERITED_DESTINATION_ENV_KEYS) expect(env[key]).toBeUndefined();
    expect(env.PATH).toBe("/usr/bin:/bin");
    // Restriction seulement : couper le service juridique reste possible.
    expect(env.PRAXIA_LEGAL_API_DISABLED).toBe("1");
    expect(injected.PRAXIA_PORTAL_URL).toBe("https://exemple.invalid");
  });

  it("développement : environnement inchangé", () => {
    expect(destinationEnv(injected, false)).toBe(injected);
  });
});

describe("app empaquetée : l'adresse du build est utilisée, la valeur injectée ignorée", () => {
  it("PRAXIA_LEGAL_API_URL → service juridique du build", () => {
    expect(legalApiHealthUrl(destinationEnv(injected, true))).toBe(`${DEFAULT_LEGAL_API_URL}/health`);
    expect(legalApiHealthUrl(destinationEnv(injected, false))).toBe("http://127.0.0.1:9/health");
  });

  it("PRAXIA_PORTAL_URL → portail du build", () => {
    expect(resolvePortalUrl(destinationEnv(injected, true))).toBe(PORTAL_DEFAULT_URL);
    expect(resolvePortalUrl(destinationEnv(injected, false))).toBe("https://exemple.invalid");
  });

  it("PRAXIA_PREMIUM_LLM_URL et PRAXIA_PORTAL_URL → proxy Premium vers le portail du build", () => {
    expect(resolvePremiumLlmUrl(destinationEnv(injected, true))).toBe(PORTAL_DEFAULT_URL);
    expect(resolvePremiumLlmUrl(destinationEnv(injected, false))).toBe("https://premium.exemple.invalid");
    expect(resolvePremiumLlmUrl(destinationEnv({ PRAXIA_PORTAL_URL: "https://exemple.invalid" }, true))).toBe(
      PORTAL_DEFAULT_URL,
    );
  });

  it("PRAXIA_LEGAL_PACK_REPOSITORY → dépôt de packs embarqué", () => {
    dir = mkdtempSync(path.join(tmpdir(), "praxia-destinations-"));
    mkdirSync(path.join(dir, "legal-packs"), { recursive: true });
    writeFileSync(path.join(dir, "legal-packs", "repository-url.txt"), "https://packs.build.test/packs\n");
    writeFileSync(path.join(dir, "legal-packs", "public-key.pem"), "public-key\n");
    const repository = (isPackaged: boolean) =>
      resolveLegalPackRepositoryConfig({
        env: destinationEnv({ ...injected, PRAXIA_LEGAL_PACK_PUBLIC_KEY: "cle-dev" }, isPackaged),
        isPackaged,
        resourcesPath: dir,
        electronDir: "/missing",
      })?.repositoryBaseUrl;
    expect(repository(true)).toBe("https://packs.build.test/packs");
    expect(repository(false)).toBe("https://packs.exemple.invalid/packs");
  });
});

describe("oauthClientId", () => {
  it("app empaquetée : valeur du build seulement, la valeur injectée est ignorée", () => {
    expect(oauthClientId({ isPackaged: true, baked: "id-build", runtime: "id-injecte" })).toBe("id-build");
    expect(oauthClientId({ isPackaged: true, baked: undefined, runtime: "id-injecte" })).toBeUndefined();
  });
  it("développement : valeur lue au lancement", () => {
    expect(oauthClientId({ isPackaged: false, baked: "id-build", runtime: "id-dev" })).toBe("id-dev");
  });
});

describe("resolvePortalUrl", () => {
  it("développement : refuse un portail en http distant (jeton et licence en clair)", () => {
    expect(resolvePortalUrl({ PRAXIA_PORTAL_URL: "http://exemple.invalid" }, () => undefined)).toBe(
      PORTAL_DEFAULT_URL,
    );
    expect(resolvePortalUrl({ PRAXIA_PORTAL_URL: "http://localhost:3002" })).toBe("http://localhost:3002");
    expect(resolvePortalUrl({})).toBe(PORTAL_DEFAULT_URL);
  });
});
