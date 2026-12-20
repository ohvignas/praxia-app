import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { makePraxiaCtx } from "./_fixtures.js";
import {
  handleMicrosoftOAuthConfigured,
  handleMicrosoftOAuthStart,
  handleMicrosoftOAuthCallback,
  handleGoogleOAuthConfigured,
  handleGoogleOAuthStart,
  handleGoogleOAuthCallback,
} from "../../src/api/v1/praxia/mail/oauth-handlers.js";
import { handleListAccounts } from "../../src/api/v1/praxia/mail/handlers.js";

const ENV_KEY = "PRAXIA_MS_CLIENT_ID";
let saved: string | undefined;

beforeEach(() => {
  saved = process.env[ENV_KEY];
});
afterEach(() => {
  if (saved === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = saved;
});

function fakeTokenFetch(): typeof fetch {
  return (() =>
    Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ access_token: "AT", refresh_token: "RT", expires_in: 3600, id_token: "" }),
    } as unknown as Response));
}

describe("handleMicrosoftOAuthConfigured", () => {
  it("false sans client id", async () => {
    delete process.env[ENV_KEY];
    const r = (await handleMicrosoftOAuthConfigured("valid-token", makePraxiaCtx())) as { ok: true; body: { configured: boolean } };
    expect(r.body.configured).toBe(false);
  });
  it("true avec client id", async () => {
    process.env[ENV_KEY] = "cid-real";
    const r = (await handleMicrosoftOAuthConfigured("valid-token", makePraxiaCtx())) as { ok: true; body: { configured: boolean } };
    expect(r.body.configured).toBe(true);
  });
  it("401 sans bearer valide", async () => {
    const r = await handleMicrosoftOAuthConfigured("bad", makePraxiaCtx());
    expect(r.ok).toBe(false);
  });
});

describe("handleMicrosoftOAuthStart", () => {
  it("400 si non configuré", async () => {
    delete process.env[ENV_KEY];
    const r = await handleMicrosoftOAuthStart("valid-token", makePraxiaCtx());
    expect(r.ok).toBe(false);
    expect((r as { status: number }).status).toBe(400);
  });
  it("renvoie une URL Microsoft si configuré", async () => {
    process.env[ENV_KEY] = "cid-real";
    const r = (await handleMicrosoftOAuthStart("valid-token", makePraxiaCtx())) as { ok: true; body: { url: string } };
    expect(r.ok).toBe(true);
    expect(r.body.url).toContain("login.microsoftonline.com");
    expect(r.body.url).toContain("client_id=cid-real");
  });
});

describe("handleMicrosoftOAuthCallback", () => {
  it("redirige avec mail_error si code manquant", async () => {
    const r = await handleMicrosoftOAuthCallback({ state: "x" }, makePraxiaCtx());
    expect(r.redirectTo).toContain("mail_error=missing_code");
  });
  it("redirige avec mail_error si state inconnu", async () => {
    const r = await handleMicrosoftOAuthCallback({ code: "c", state: "inconnu" }, makePraxiaCtx(), { fetchImpl: fakeTokenFetch() });
    expect(r.redirectTo).toContain("mail_error=exchange_failed");
  });

  it("round-trip start→callback : crée le compte Microsoft et redirige mail_connected", async () => {
    process.env[ENV_KEY] = "cid-real";
    const ctx = makePraxiaCtx();
    const start = (await handleMicrosoftOAuthStart("valid-token", ctx)) as { ok: true; body: { url: string } };
    const state = new URL(start.body.url).searchParams.get("state");
    expect(state).toBeTruthy();

    const cb = await handleMicrosoftOAuthCallback(
      { code: "AUTH_CODE", state: state as string },
      ctx,
      { fetchImpl: fakeTokenFetch() },
    );
    expect(cb.redirectTo).toContain("mail_connected=microsoft");

    const list = (await handleListAccounts("valid-token", ctx)) as { ok: true; body: { data: Array<{ id: string; provider: string }> } };
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]?.provider).toBe("microsoft");

    // Sync initiale fire-and-forget au callback : dossiers déjà synchronisés.
    await new Promise((r) => setTimeout(r, 0));
    const folders = ctx.mail.listFolders({ account_id: list.body.data[0]!.id });
    expect(folders.some((f) => f.role === "inbox")).toBe(true);
  });
});

describe("OAuth Google handlers", () => {
  const ID = "PRAXIA_GOOGLE_CLIENT_ID";
  const SEC = "PRAXIA_GOOGLE_CLIENT_SECRET";
  let savedId: string | undefined;
  let savedSec: string | undefined;
  beforeEach(() => {
    savedId = process.env[ID];
    savedSec = process.env[SEC];
  });
  afterEach(() => {
    if (savedId === undefined) delete process.env[ID]; else process.env[ID] = savedId;
    if (savedSec === undefined) delete process.env[SEC]; else process.env[SEC] = savedSec;
  });

  it("configured false sans id/secret, true avec les deux", async () => {
    delete process.env[ID]; delete process.env[SEC];
    let r = (await handleGoogleOAuthConfigured("valid-token", makePraxiaCtx())) as { ok: true; body: { configured: boolean } };
    expect(r.body.configured).toBe(false);
    process.env[ID] = "gid"; process.env[SEC] = "gsec";
    r = (await handleGoogleOAuthConfigured("valid-token", makePraxiaCtx())) as { ok: true; body: { configured: boolean } };
    expect(r.body.configured).toBe(true);
  });

  it("start 400 si non configuré", async () => {
    delete process.env[ID]; delete process.env[SEC];
    const r = await handleGoogleOAuthStart("valid-token", makePraxiaCtx());
    expect(r.ok).toBe(false);
    expect((r as { status: number }).status).toBe(400);
  });

  it("round-trip start→callback : crée le compte gmail", async () => {
    process.env[ID] = "gid"; process.env[SEC] = "gsec";
    const ctx = makePraxiaCtx();
    const start = (await handleGoogleOAuthStart("valid-token", ctx)) as { ok: true; body: { url: string } };
    expect(start.body.url).toContain("accounts.google.com");
    const state = new URL(start.body.url).searchParams.get("state");

    const cb = await handleGoogleOAuthCallback(
      { code: "AUTH_CODE", state: state as string },
      ctx,
      { fetchImpl: fakeTokenFetch() },
    );
    expect(cb.redirectTo).toContain("mail_connected=gmail");

    const list = (await handleListAccounts("valid-token", ctx)) as { ok: true; body: { data: Array<{ provider: string }> } };
    expect(list.body.data.some((a) => a.provider === "gmail")).toBe(true);
  });
});
