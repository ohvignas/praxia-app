import { describe, it, expect } from "vitest";
// @ts-expect-error — module .mjs sans déclarations de types (script de build pur)
import { parseEnvLocal, resolveOauthId, buildOauthDefines, buildBakedOauthGlobal, OAUTH_PUBLIC_ID_KEYS, readEnvLocalContent } from "../scripts/oauth-bake.mjs";

describe("oauth-bake", () => {
  it("parseEnvLocal lit les paires, ignore commentaires/vides et retire les guillemets", () => {
    const env = parseEnvLocal('# commentaire\n\nPRAXIA_GOOGLE_CLIENT_ID="abc.apps"\nFOO=bar\n');
    expect(env.PRAXIA_GOOGLE_CLIENT_ID).toBe("abc.apps");
    expect(env.FOO).toBe("bar");
  });

  it("resolveOauthId : env du build prioritaire sur .env.local", () => {
    const v = resolveOauthId("PRAXIA_GOOGLE_CLIENT_ID", { PRAXIA_GOOGLE_CLIENT_ID: "env" }, { PRAXIA_GOOGLE_CLIENT_ID: "file" });
    expect(v).toBe("env");
  });

  it("resolveOauthId : retombe sur .env.local si env absent", () => {
    expect(resolveOauthId("PRAXIA_GOOGLE_CLIENT_ID", {}, { PRAXIA_GOOGLE_CLIENT_ID: "file" })).toBe("file");
  });

  it("resolveOauthId : undefined si valeur vide partout", () => {
    expect(resolveOauthId("PRAXIA_GOOGLE_CLIENT_ID", { PRAXIA_GOOGLE_CLIENT_ID: "" }, {})).toBeUndefined();
  });

  it("resolveOauthId : la variante DESKTOP prime sur le client générique (Web)", () => {
    const v = resolveOauthId(
      "PRAXIA_GOOGLE_CLIENT_ID",
      { PRAXIA_GOOGLE_DESKTOP_CLIENT_ID: "desktop-id", PRAXIA_GOOGLE_CLIENT_ID: "web-id" },
      {},
    );
    expect(v).toBe("desktop-id");
  });

  it("buildOauthDefines : bake la variante DESKTOP sous la clé runtime PRAXIA_GOOGLE_CLIENT_ID", () => {
    const { defines } = buildOauthDefines(
      { PRAXIA_GOOGLE_DESKTOP_CLIENT_ID: "desktop-id", PRAXIA_GOOGLE_CLIENT_ID: "web-id" },
      {},
    );
    expect(defines["process.env.PRAXIA_GOOGLE_CLIENT_ID"]).toBe('"desktop-id"');
  });

  it("buildOauthDefines : bake l'ID présent comme littéral JSON et le liste", () => {
    const { defines, baked } = buildOauthDefines({ PRAXIA_GOOGLE_CLIENT_ID: "gid-123" }, {});
    expect(defines["process.env.PRAXIA_GOOGLE_CLIENT_ID"]).toBe('"gid-123"');
    expect(baked).toEqual(["PRAXIA_GOOGLE_CLIENT_ID"]);
  });

  it("buildOauthDefines : ID absent → pas de define (lecture runtime conservée)", () => {
    const { defines, baked } = buildOauthDefines({}, {});
    expect(defines).toEqual({});
    expect(baked).toEqual([]);
  });

  it("ne bake JAMAIS le client secret, même fourni dans l'env", () => {
    const { defines } = buildOauthDefines(
      { PRAXIA_GOOGLE_CLIENT_ID: "gid", PRAXIA_GOOGLE_CLIENT_SECRET: "SECRET" },
      {},
    );
    const serialized = JSON.stringify(defines);
    expect(serialized).not.toContain("SECRET");
    expect(serialized).not.toContain("CLIENT_SECRET");
    expect(OAUTH_PUBLIC_ID_KEYS).not.toContain("PRAXIA_GOOGLE_CLIENT_SECRET");
  });

  describe("readEnvLocalContent", () => {
    it("lit le .env.local de la racine fournie quand il existe", () => {
      const content = readEnvLocalContent("/repo", {
        readText: (p: string) => (p === "/repo/.env.local" ? "PRAXIA_GOOGLE_CLIENT_ID=gid" : raise(p)),
        gitMainRoot: () => "/main",
      });
      expect(content).toBe("PRAXIA_GOOGLE_CLIENT_ID=gid");
    });

    it("retombe sur le .env.local du worktree principal git si la racine fournie n'en a pas (build worktree)", () => {
      const content = readEnvLocalContent("/repo/.worktrees/wt", {
        readText: (p: string) => (p === "/main/.env.local" ? "PRAXIA_MS_CLIENT_ID=mid" : raise(p)),
        gitMainRoot: () => "/main",
      });
      expect(content).toBe("PRAXIA_MS_CLIENT_ID=mid");
    });

    it("ne relit pas la même racine deux fois quand on n'est pas dans un worktree", () => {
      const seen: string[] = [];
      const content = readEnvLocalContent("/main", {
        readText: (p: string) => {
          seen.push(p);
          return raise(p);
        },
        gitMainRoot: () => "/main",
      });
      expect(content).toBe("");
      expect(seen).toEqual(["/main/.env.local"]);
    });

    it("retourne une chaîne vide si introuvable partout (env du build seul)", () => {
      const content = readEnvLocalContent("/repo", {
        readText: (p: string) => raise(p),
        gitMainRoot: () => undefined,
      });
      expect(content).toBe("");
    });
  });
});

describe("buildBakedOauthGlobal", () => {
  it("expose au principal les seuls identifiants publics bakés (jamais le secret), même absents", () => {
    const { __PRAXIA_BAKED_OAUTH__: raw } = buildBakedOauthGlobal(
      { PRAXIA_GOOGLE_DESKTOP_CLIENT_ID: "g-desktop", PRAXIA_GOOGLE_CLIENT_SECRET: "s" },
      {},
    );
    expect(JSON.parse(raw)).toEqual({ PRAXIA_GOOGLE_CLIENT_ID: "g-desktop" });
    expect(JSON.parse(buildBakedOauthGlobal({}, {}).__PRAXIA_BAKED_OAUTH__)).toEqual({});
  });
});

/** Simule un readFileSync qui lève sur fichier absent. */
function raise(path: string): never {
  throw new Error(`ENOENT: ${path}`);
}
