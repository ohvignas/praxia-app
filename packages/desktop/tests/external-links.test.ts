import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { CREATE_KEY_HOSTS, ONLINE_PROVIDERS } from "@praxia/model-selector/public";
import { beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
  shell: { openExternal: vi.fn(async () => undefined) },
  dialog: { showMessageBox: vi.fn(async () => ({ response: 1, checkboxChecked: false })) },
}));
vi.mock("electron", () => electron);

import {
  EXTERNAL_LINK_PROMPT,
  TRUSTED_EXTERNAL_HOSTS,
  classifyExternalUrl,
  createWindowOpenHandler,
  externalHostLabel,
  openExternalSafely,
  openExternalUrl,
  setOauthClientIds,
} from "../electron/external-links";
import { buildGoogleAuthUrl } from "../electron/email/google-oauth";
import { microsoftOauthConfig } from "../electron/email/microsoft-oauth";
import { buildAuthUrl } from "../electron/email/oauth-pkce";

describe("classifyExternalUrl — hôtes de confiance", () => {
  it.each([
    "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006419280",
    "https://www.courdecassation.fr/decision/5fca7a",
    "https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32016R0679",
    "https://www.conseil-etat.fr/",
    "https://bofip.impots.gouv.fr/bofip/1-PGP.html",
    "https://www.service-public.gouv.fr/particuliers/vosdroits/F1",
    "https://www.journal-officiel.gouv.fr/pages/bocc/",
    "https://praxia.illith.com/compte",
    "https://console.mistral.ai/api-keys",
    "https://admin.mistral.ai/",
    "https://openrouter.ai/settings/privacy",
  ])("%s → trusted", (url) => {
    expect(classifyExternalUrl(url)).toBe("trusted");
  });

  it("reprend tous les hôtes « Créer une clé » et de réglages des fiches, sans les recopier", () => {
    for (const host of CREATE_KEY_HOSTS) expect(TRUSTED_EXTERNAL_HOSTS.has(host)).toBe(true);
    for (const sheet of Object.values(ONLINE_PROVIDERS)) {
      if (sheet.privacySettingsUrl) expect(TRUSTED_EXTERNAL_HOSTS.has(new URL(sheet.privacySettingsUrl).hostname)).toBe(true);
    }
  });

  it("point final : retiré avant comparaison (un seul)", () => {
    expect(classifyExternalUrl("https://www.legifrance.gouv.fr./codes")).toBe("trusted");
    expect(classifyExternalUrl("https://WWW.LEGIFRANCE.GOUV.FR./")).toBe("trusted");
    expect(classifyExternalUrl("https://www.legifrance.gouv.fr../")).toBe("confirm");
  });

  it("Stripe : jamais de confiance par défaut (un lien Stripe dans une réponse de l'IA demande confirmation)", () => {
    expect(TRUSTED_EXTERNAL_HOSTS.has("checkout.stripe.com")).toBe(false);
    expect(classifyExternalUrl("https://checkout.stripe.com/c/pay/cs_test_a1")).toBe("confirm");
  });

  it("Stripe : confiance explicite « stripe-checkout », checkout.stripe.com exact seulement", () => {
    const t = "stripe-checkout" as const;
    expect(classifyExternalUrl("https://checkout.stripe.com/c/pay/cs_test_a1", t)).toBe("trusted");
    expect(classifyExternalUrl("https://billing.stripe.com/p/session/test_x", t)).toBe("confirm");
    expect(classifyExternalUrl("https://evil.example/", t)).toBe("confirm");
    expect(classifyExternalUrl("https://checkout.stripe.com.evil.com/", t)).toBe("confirm");
    expect(classifyExternalUrl("https://billing.stripe.com/p/session/test_x")).toBe("confirm");
    expect(classifyExternalUrl("https://stripe.com/")).toBe("confirm");
    expect(classifyExternalUrl("https://evil.checkout.stripe.com/")).toBe("confirm");
    expect(classifyExternalUrl("https://checkout.stripe.com.evil.com/")).toBe("confirm");
  });

  it("majuscules : normalisées par URL", () => {
    expect(classifyExternalUrl("HTTPS://WWW.LEGIFRANCE.GOUV.FR/codes")).toBe("trusted");
  });

  it("port 443 explicite = port standard", () => {
    expect(classifyExternalUrl("https://www.legifrance.gouv.fr:443/")).toBe("trusted");
  });
});

describe("classifyExternalUrl — OAuth e-mail : seulement nos URL d'autorisation", () => {
  const GOOGLE_ID = "abc.apps.googleusercontent.com";
  const MS_ID = "00000000-0000-0000-0000-000000000000";
  beforeEach(() => setOauthClientIds({ google: () => GOOGLE_ID, microsoft: () => MS_ID }));

  it("client_id d'un autre client OAuth (pas celui de Praxia) → confirm", () => {
    const google = buildGoogleAuthUrl({ clientId: "autre.apps.googleusercontent.com", redirectUri: "http://127.0.0.1:53682/callback", state: "s", challenge: "c" });
    expect(classifyExternalUrl(google)).toBe("confirm");
    const cfg = microsoftOauthConfig("11111111-1111-1111-1111-111111111111");
    const ms = buildAuthUrl({ authEndpoint: cfg.authEndpoint, clientId: cfg.clientId, redirectUri: "http://localhost:53682/", scopes: cfg.scopes, state: "s", challenge: "c" });
    expect(classifyExternalUrl(ms)).toBe("confirm");
  });

  it("client OAuth de Praxia non configuré : jamais de confiance, même avec un client_id vide", () => {
    setOauthClientIds({ google: () => undefined, microsoft: () => undefined });
    const google = buildGoogleAuthUrl({ clientId: "", redirectUri: "http://127.0.0.1:53682/callback", state: "s", challenge: "c" });
    expect(classifyExternalUrl(google)).toBe("confirm");
    expect(classifyExternalUrl(buildGoogleAuthUrl({ clientId: GOOGLE_ID, redirectUri: "http://127.0.0.1:53682/callback", state: "s", challenge: "c" }))).toBe("confirm");
  });

  it("URL Google construite par l'app (buildGoogleAuthUrl) → trusted avec la confiance OAuth du principal seulement", () => {
    const url = buildGoogleAuthUrl({ clientId: GOOGLE_ID, redirectUri: "http://127.0.0.1:53682/callback", state: "s", challenge: "c" });
    expect(classifyExternalUrl(url, "oauth-authorize")).toBe("trusted");
    // window.open ou lien d'une réponse : jamais de confiance, même pour notre URL exacte.
    expect(classifyExternalUrl(url)).toBe("confirm");
    expect(classifyExternalUrl(url, "stripe-checkout")).toBe("confirm");
  });

  it("URL Microsoft construite par l'app (buildAuthUrl + microsoftOauthConfig) → trusted", () => {
    const cfg = microsoftOauthConfig(MS_ID);
    const url = buildAuthUrl({ authEndpoint: cfg.authEndpoint, clientId: cfg.clientId, redirectUri: "http://localhost:53682/", scopes: cfg.scopes, state: "s", challenge: "c" });
    expect(classifyExternalUrl(url, "oauth-authorize")).toBe("trusted");
    expect(classifyExternalUrl(url)).toBe("confirm");
  });

  it.each([
    "https://accounts.google.com/",
    "https://accounts.google.com/ServiceLogin",
    "https://accounts.google.com/o/oauth2/v2/auth",
    "https://accounts.google.com/o/oauth2/v2/auth?client_id=x&redirect_uri=https%3A%2F%2Fevil.com%2Fcb",
    "https://accounts.google.com/o/oauth2/v2/auth?client_id=x&redirect_uri=http%3A%2F%2Fevil.com%3A1%2Fcallback",
    "https://accounts.google.com/o/oauth2/v2/auth/x?redirect_uri=http%3A%2F%2F127.0.0.1%3A1%2Fcallback",
    "https://login.microsoftonline.com/",
    "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    "https://login.microsoftonline.com/autre-tenant/oauth2/v2.0/authorize?redirect_uri=http%3A%2F%2Flocalhost%3A1%2F",
    "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?redirect_uri=https%3A%2F%2Fevil.com%2F",
    "https://evil.accounts.google.com/o/oauth2/v2/auth?redirect_uri=http%3A%2F%2F127.0.0.1%3A1%2Fcallback",
  ])("%s → confirm", (url) => {
    expect(classifyExternalUrl(url)).toBe("confirm");
    expect(classifyExternalUrl(url, "oauth-authorize")).toBe("confirm");
  });
});

describe("praxia.legal retiré du desktop", () => {
  const domain = ["praxia", "legal"].join(".");
  it("absent de la liste de confiance", () => {
    expect(TRUSTED_EXTERNAL_HOSTS.has(domain)).toBe(false);
  });
  it("aucune occurrence du domaine dans electron/ ni renderer/ (clés localStorage « praxia.legal.* » exclues)", () => {
    const re = new RegExp(`${domain.replace(".", "\\.")}(?!\\.)`);
    const offenders: string[] = [];
    for (const dir of ["../electron", "../renderer"]) {
      const root = path.resolve(__dirname, dir);
      const walk = (d: string): void => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) walk(p);
          else if (/\.(ts|tsx|html|json)$/.test(e.name) && re.test(readFileSync(p, "utf8"))) offenders.push(path.relative(root, p));
        }
      };
      walk(root);
    }
    expect(offenders).toEqual([]);
  });
});

describe("classifyExternalUrl — hôte inconnu → confirm", () => {
  it.each([
    "https://example.com/",
    "https://evil-legifrance.gouv.fr/",
    "https://legifrance.gouv.fr.evil.com/",
    "https://www.legifrance.gouv.fr.evil.com/",
    "https://sub.www.legifrance.gouv.fr/",
    "https://legifrance.gouv.fr/",
    "https://www.legifrance.gouv.fr%2eevil.com/",
    "https://www.légifrance.gouv.fr/",
    "https://93.184.216.34/",
  ])("%s → confirm", (url) => {
    expect(classifyExternalUrl(url)).toBe("confirm");
  });
});

describe("classifyExternalUrl — refus", () => {
  it.each([
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "http://www.legifrance.gouv.fr/",
    "praxia://open",
    "app://praxia/index.html",
    "mailto:a@b.fr",
    "smb://share/x",
    "ftp://www.legifrance.gouv.fr/",
    "vscode://file/etc",
    "https://user:pass@www.legifrance.gouv.fr/",
    "https://user@www.legifrance.gouv.fr/",
    "https://www.legifrance.gouv.fr:8443/",
    "https://www.legifrance.gouv.fr:80/",
    "https://www.legifrance.gouv.fr:444/",
    "https://checkout.stripe.com:8443/c/pay/x",
    "https://example.com:8443/",
    "https://user@example.com/",
    "https://:pass@example.com/",
    "http://checkout.stripe.com/c/pay/x",
    "https://www.legifrance.gouv.fr\\@evil.com/",
    "https:\\\\www.legifrance.gouv.fr/",
    "pas une url",
    "",
    "https://",
  ])("%s → refuse", (url) => {
    expect(classifyExternalUrl(url)).toBe("refuse");
  });

  it("valeur non textuelle → refuse", () => {
    expect(classifyExternalUrl(undefined as unknown as string)).toBe("refuse");
    expect(classifyExternalUrl(42 as unknown as string)).toBe("refuse");
  });
});

describe("externalHostLabel", () => {
  it("IDN : forme décodée et forme ASCII côte à côte", () => {
    const label = externalHostLabel("https://www.légifrance.gouv.fr/");
    expect(label).toBe("www.légifrance.gouv.fr (www.xn--lgifrance-b4a.gouv.fr)");
  });
  it("punycode saisi : décodé, ASCII à côté", () => {
    expect(externalHostLabel("https://xn--80ak6aa92e.com/")).toBe("аррӏе.com (xn--80ak6aa92e.com)");
  });
  it("hôte ASCII : une seule forme", () => {
    expect(externalHostLabel("https://example.com/x")).toBe("example.com");
  });
});

describe("openExternalUrl", () => {
  const deps = () => ({ openExternal: vi.fn(async () => undefined), confirm: vi.fn(async () => false) });

  it("trusted : ouvre directement l'URL normalisée, sans confirmation", async () => {
    const d = deps();
    await expect(openExternalUrl("HTTPS://WWW.LEGIFRANCE.GOUV.FR/codes", d)).resolves.toBe("opened");
    expect(d.confirm).not.toHaveBeenCalled();
    expect(d.openExternal).toHaveBeenCalledWith("https://www.legifrance.gouv.fr/codes");
  });

  it("confirm + Annuler : rien n'est ouvert", async () => {
    const d = deps();
    await expect(openExternalUrl("https://example.com/", d)).resolves.toBe("canceled");
    expect(d.confirm).toHaveBeenCalledWith("example.com");
    expect(d.openExternal).not.toHaveBeenCalled();
  });

  it("confirm + Ouvrir : ouvre", async () => {
    const d = deps();
    d.confirm.mockResolvedValueOnce(true);
    await expect(openExternalUrl("https://example.com/a", d)).resolves.toBe("opened");
    expect(d.openExternal).toHaveBeenCalledWith("https://example.com/a");
  });

  it("refuse : ni question ni ouverture", async () => {
    const d = deps();
    await expect(openExternalUrl("file:///etc/passwd", d)).resolves.toBe("refused");
    expect(d.confirm).not.toHaveBeenCalled();
    expect(d.openExternal).not.toHaveBeenCalled();
  });
});

describe("openExternalSafely (boîte native)", () => {
  beforeEach(() => {
    electron.shell.openExternal.mockClear();
    electron.dialog.showMessageBox.mockClear();
  });

  it("hôte inconnu : boîte native, Ouvrir / Annuler, Annuler par défaut et sur Échap, hôte en clair", async () => {
    const parent = { id: 1 } as never;
    await expect(openExternalSafely("https://www.légifrance.gouv.fr/", parent)).resolves.toBe("canceled");
    expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(1);
    const [win, opts] = electron.dialog.showMessageBox.mock.calls[0] as unknown as [unknown, Record<string, unknown>];
    expect(win).toBe(parent);
    expect(opts.message).toBe(EXTERNAL_LINK_PROMPT);
    expect(EXTERNAL_LINK_PROMPT).toBe("Ouvrir ce lien dans votre navigateur ?");
    expect(opts.buttons).toEqual(["Ouvrir", "Annuler"]);
    expect(opts.defaultId).toBe(1);
    expect(opts.cancelId).toBe(1);
    expect(String(opts.detail)).toContain("www.légifrance.gouv.fr (www.xn--lgifrance-b4a.gouv.fr)");
    expect(electron.shell.openExternal).not.toHaveBeenCalled();
  });

  it("Ouvrir (réponse 0) : ouvre", async () => {
    electron.dialog.showMessageBox.mockResolvedValueOnce({ response: 0, checkboxChecked: false });
    await expect(openExternalSafely("https://example.com/", null)).resolves.toBe("opened");
    expect(electron.shell.openExternal).toHaveBeenCalledWith("https://example.com/");
  });

  it("sans fenêtre parente : boîte quand même", async () => {
    await openExternalSafely("https://example.com/", null);
    expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(1);
    expect((electron.dialog.showMessageBox.mock.calls[0] as unknown[]).length).toBe(1);
  });

  it("une seule boîte à la fois : les demandes pendant qu'elle est affichée sont ignorées (canceled, rien d'ouvert)", async () => {
    let answer: (v: { response: number; checkboxChecked: boolean }) => void = () => undefined;
    electron.dialog.showMessageBox.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const first = openExternalSafely("https://example.com/a", null);
    await new Promise((r) => setImmediate(r));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(openExternalSafely("https://example.org/b", null)).resolves.toBe("canceled");
    await expect(openExternalSafely("https://example.net/c", null)).resolves.toBe("canceled");
    expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(1);
    // Demandes ignorées journalisées (hôte seulement).
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).toContain("example.org");
    warn.mockRestore();
    answer({ response: 0, checkboxChecked: false });
    await expect(first).resolves.toBe("opened");
    expect(electron.shell.openExternal).toHaveBeenCalledTimes(1);
    expect(electron.shell.openExternal).toHaveBeenCalledWith("https://example.com/a");
    // Boîte fermée : la suivante s'affiche de nouveau.
    await openExternalSafely("https://example.org/d", null);
    expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(2);
  });

  it("confiance explicite transmise : Checkout Stripe sans boîte ; sans elle, boîte", async () => {
    await expect(openExternalSafely("https://checkout.stripe.com/c/pay/cs_x", null, "stripe-checkout")).resolves.toBe("opened");
    expect(electron.dialog.showMessageBox).not.toHaveBeenCalled();
    await expect(openExternalSafely("https://checkout.stripe.com/c/pay/cs_x", null)).resolves.toBe("canceled");
    expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(1);
  });

  it("main.ts : seul praxia:premium-checkout passe « stripe-checkout » ; window.open ne passe aucune confiance", () => {
    const main = readFileSync(path.resolve(__dirname, "../electron/main.ts"), "utf8");
    expect(main.match(/"stripe-checkout"/g)?.length).toBe(1);
    const checkout = main.slice(main.indexOf('secureIpc.handle("praxia:premium-checkout"'));
    expect(checkout.slice(0, checkout.indexOf("\n});\n"))).toContain(
      'openExternalSafely(target.href, BrowserWindow.fromWebContents(event.sender), "stripe-checkout")',
    );
    expect(main).not.toContain('"oauth-authorize"');
    expect(main).toContain("void openExternalSafely(url, BrowserWindow.fromWebContents(contents)).catch(() => undefined);");
  });

  it("trusted : aucune boîte", async () => {
    await expect(openExternalSafely("https://www.legifrance.gouv.fr/", null)).resolves.toBe("opened");
    expect(electron.dialog.showMessageBox).not.toHaveBeenCalled();
  });
});

describe("createWindowOpenHandler", () => {
  it.each(["https://www.legifrance.gouv.fr/", "https://example.com/", "file:///etc/passwd", "javascript:alert(1)", ""])(
    "%s → toujours { action: 'deny' }, ouverture déléguée hors de la fenêtre",
    async (url) => {
      const open = vi.fn();
      const handler = createWindowOpenHandler(open);
      expect(handler({ url } as never)).toEqual({ action: "deny" });
      expect(open).not.toHaveBeenCalled();
      await new Promise((r) => setImmediate(r));
      expect(open).toHaveBeenCalledWith(url);
    },
  );
});

describe("aucun shell.openExternal direct hors du module", () => {
  it("electron/** ne l'appelle que depuis external-links.ts", () => {
    const root = path.resolve(__dirname, "../electron");
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.ts$/.test(e.name) && e.name !== "external-links.ts" && /shell\.openExternal\(/.test(readFileSync(p, "utf8"))) {
          offenders.push(path.relative(root, p));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
