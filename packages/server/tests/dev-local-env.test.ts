import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { childEnvFor, importGrantToken, persistedEnv, realDataDirRefusal, seedValue } from "../scripts/dev-local-env.mjs";

describe("dev:full — environnement des processus enfants", () => {
  const fileEnv = {
    PRAXIA_AGENT_BASE_URL: "",
    PRAXIA_AGENT_API_KEY: "",
    PRAXIA_AGENT_MODEL: "gemma4:e2b",
    PRAXIA_DATA_DIR: "/repo/.praxia-dev-data",
    PRAXIA_DB_KEY: "a".repeat(64),
    PRAXIA_BRIDGE_TOKEN: "x".repeat(48),
    PRAXIA_CASE_VECTOR_SEARCH: "bge-m3",
    PERPLEXITY_API_KEY: "",
  };

  it("une variable de la liste blanche (modèle distant, recherche) l'emporte sur .env.local", () => {
    const env = childEnvFor(fileEnv, {
      PRAXIA_AGENT_BASE_URL: "https://modele.example/v1",
      PRAXIA_AGENT_API_KEY: "cle-de-test",
      PRAXIA_AGENT_MODEL: "modele-distant",
      PRAXIA_CASE_VECTOR_SEARCH: "off",
      PERPLEXITY_API_KEY: "jeton-de-test",
    });
    expect(env.PRAXIA_AGENT_BASE_URL).toBe("https://modele.example/v1");
    expect(env.PRAXIA_AGENT_API_KEY).toBe("cle-de-test");
    expect(env.PRAXIA_AGENT_MODEL).toBe("modele-distant");
    expect(env.PRAXIA_CASE_VECTOR_SEARCH).toBe("off");
    expect(env.PERPLEXITY_API_KEY).toBe("jeton-de-test");
  });

  it("une variable hors liste blanche ne remplace jamais .env.local", () => {
    const env = childEnvFor(fileEnv, { PRAXIA_BRIDGE_TOKEN: "y".repeat(48) });
    expect(env.PRAXIA_BRIDGE_TOKEN).toBe("x".repeat(48));
  });

  it("PRAXIA_DATA_DIR ou PRAXIA_DB_KEY différents de .env.local : refus, sans afficher la valeur", () => {
    expect(() => childEnvFor(fileEnv, { PRAXIA_DATA_DIR: "/ailleurs" })).toThrow(/PRAXIA_DATA_DIR/);
    let message = "";
    try {
      childEnvFor(fileEnv, { PRAXIA_DB_KEY: "b".repeat(64) });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/PRAXIA_DB_KEY/);
    expect(message).not.toContain("b".repeat(16));
    expect(message).not.toContain("a".repeat(16));
  });

  it("PRAXIA_DATA_DIR ou PRAXIA_DB_KEY égaux à .env.local : acceptés", () => {
    const env = childEnvFor(fileEnv, { PRAXIA_DATA_DIR: fileEnv.PRAXIA_DATA_DIR, PRAXIA_DB_KEY: fileEnv.PRAXIA_DB_KEY });
    expect(env.PRAXIA_DATA_DIR).toBe(fileEnv.PRAXIA_DATA_DIR);
  });

  it("adresse du modèle distant sans identifiant de modèle : refus (sinon modèle local envoyé au serveur distant)", () => {
    expect(() => childEnvFor(fileEnv, { PRAXIA_AGENT_BASE_URL: "https://modele.example/v1" })).toThrow(
      /PRAXIA_AGENT_MODEL/,
    );
    expect(() =>
      childEnvFor(fileEnv, { PRAXIA_AGENT_BASE_URL: "https://modele.example/v1", PRAXIA_AGENT_MODEL: "m" }),
    ).not.toThrow();
  });

  it("une variable vide ou absente ne remplace pas la valeur du fichier", () => {
    const env = childEnvFor(fileEnv, { PRAXIA_AGENT_MODEL: "", PATH: "/usr/bin" });
    expect(env.PRAXIA_AGENT_MODEL).toBe("gemma4:e2b");
    expect(env.PRAXIA_BRIDGE_TOKEN).toBe("x".repeat(48));
    expect(env.PATH).toBe("/usr/bin");
  });
});

describe("dev:full — valeur initiale de .env.local", () => {
  it("le fichier existant l'emporte, puis l'environnement, puis la valeur par défaut", () => {
    expect(seedValue({ PRAXIA_DATA_DIR: "/fichier" }, { PRAXIA_DATA_DIR: "/env" }, "PRAXIA_DATA_DIR", "/defaut")).toBe(
      "/fichier",
    );
    expect(seedValue({}, { PRAXIA_DATA_DIR: "/env" }, "PRAXIA_DATA_DIR", "/defaut")).toBe("/env");
    expect(seedValue({}, { PRAXIA_DATA_DIR: "" }, "PRAXIA_DATA_DIR", "/defaut")).toBe("/defaut");
  });
});

describe("dev:full — ce qui est écrit dans .env.local", () => {
  const env = {
    PRAXIA_DB_KEY: "a".repeat(64),
    PRAXIA_AGENT_API_KEY: "cle-env",
    PERPLEXITY_API_KEY: "jeton-env",
    PRAXIA_GOOGLE_CLIENT_SECRET: "secret-env",
    PRAXIA_BRIDGE_TOKEN: "x".repeat(48),
  };

  it("un secret venu de l'environnement (conteneur) n'est jamais écrit sur disque", () => {
    const written = persistedEnv(env, {}, {
      PRAXIA_DB_KEY: "a".repeat(64),
      PRAXIA_AGENT_API_KEY: "cle-env",
      PERPLEXITY_API_KEY: "jeton-env",
      PRAXIA_GOOGLE_CLIENT_SECRET: "secret-env",
    });
    expect(written.PRAXIA_DB_KEY).toBe("");
    expect(written.PRAXIA_AGENT_API_KEY).toBe("");
    expect(written.PERPLEXITY_API_KEY).toBe("");
    expect(written.PRAXIA_GOOGLE_CLIENT_SECRET).toBe("");
    expect(written.PRAXIA_BRIDGE_TOKEN).toBe("x".repeat(48));
  });

  it("un secret généré ou déjà présent dans .env.local reste écrit (poste local)", () => {
    const written = persistedEnv(env, { PRAXIA_AGENT_API_KEY: "cle-env", PERPLEXITY_API_KEY: "jeton-env" }, {});
    expect(written.PRAXIA_DB_KEY).toBe("a".repeat(64));
    expect(written.PRAXIA_AGENT_API_KEY).toBe("cle-env");
    expect(written.PERPLEXITY_API_KEY).toBe("jeton-env");
  });
});

describe("dev:full — jeton d'émission des grants d'import", () => {
  const bridge = "x".repeat(48);
  const fresh = () => "z".repeat(48);

  it("jamais égal au jeton interface → backend (public dans le JS servi)", () => {
    expect(importGrantToken({}, bridge, fresh)).toBe("z".repeat(48));
    // Ancien .env.local où le jeton valait le bearer : remplacé.
    expect(importGrantToken({ PRAXIA_IMPORT_GRANT_TOKEN: bridge }, bridge, fresh)).toBe("z".repeat(48));
  });

  it("un jeton distinct déjà écrit est gardé", () => {
    expect(importGrantToken({ PRAXIA_IMPORT_GRANT_TOKEN: "y".repeat(48) }, bridge, fresh)).toBe("y".repeat(48));
  });

  it("le générateur ne peut pas rendre le bearer", () => {
    expect(() => importGrantToken({}, bridge, () => bridge)).toThrow(/import/i);
  });
});

describe("dev:full — jamais sur les vraies données de l'app", () => {
  function fakeHome(): { home: string; userData: string; dataRoot: string; done: () => void } {
    const home = realpathSync(mkdtempSync(path.join(tmpdir(), "dev-full-home-")));
    const userData = path.join(home, "Library", "Application Support", "@praxia", "desktop");
    const dataRoot = path.join(home, "Desktop", "praxia-ia");
    mkdirSync(userData, { recursive: true });
    mkdirSync(path.join(dataRoot, "data"), { recursive: true });
    writeFileSync(path.join(userData, "storage.json"), JSON.stringify({ version: 1, dataRoot }));
    return { home, userData, dataRoot, done: () => rmSync(home, { recursive: true, force: true }) };
  }

  it("refuse le vrai dataRoot, un dossier dedans, un parent, ou le vrai dossier de config (lien compris)", () => {
    const h = fakeHome();
    try {
      for (const dir of [h.dataRoot, path.join(h.dataRoot, "data"), path.join(h.home, "Desktop"), h.userData]) {
        expect(realDataDirRefusal(dir, h.home)).toMatch(/PRAXIA_DATA_DIR/);
      }
      symlinkSync(h.dataRoot, path.join(h.home, "lien"));
      expect(realDataDirRefusal(path.join(h.home, "lien"), h.home)).toMatch(/PRAXIA_DATA_DIR/);
    } finally {
      h.done();
    }
  });

  it("accepte un dossier de dev à part (dossier pas encore créé compris)", () => {
    const h = fakeHome();
    try {
      expect(realDataDirRefusal(path.join(h.home, "repo", ".praxia-dev-data"), h.home)).toBeNull();
    } finally {
      h.done();
    }
  });

  it("sans app installée (pas de storage.json) : seul le dossier de config est protégé", () => {
    const home = realpathSync(mkdtempSync(path.join(tmpdir(), "dev-full-home-")));
    try {
      expect(realDataDirRefusal(path.join(home, "Desktop", "praxia-ia"), home)).toBeNull();
      expect(realDataDirRefusal(path.join(home, "Library", "Application Support", "@praxia"), home)).toMatch(/PRAXIA_DATA_DIR/);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
