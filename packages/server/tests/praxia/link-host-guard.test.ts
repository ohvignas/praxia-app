// H2 (audit sécurité 2026-11) : un poste appairé par Praxia Link (identité `source: "link"`)
// garde l'accès aux dossiers mais ne peut PAS faire les actions d'administration de l'hôte.
// La garde se fonde sur le jeton qui a authentifié, jamais sur un en-tête (canal Tailscale :
// la requête arrive en boucle locale sans `x-praxia-link-proxied`).
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";

import type { PraxiaIdentity } from "../../src/api/v1/praxia/context.js";
import { createProductionPraxiaAuth, runWithRequestAuth } from "../../src/auth/request-auth.js";
import {
  handleApproveLinkHostDevice,
  handleEnableLinkHost,
  handleGetLinkHostStatus,
  handleListLinkHostAudit,
  handleListLinkHostDevices,
  handlePatchLinkHostChannels,
  handleRegenerateLinkHostInvite,
  handleRevokeLinkHostDevice,
} from "../../src/api/v1/praxia/link/handlers.js";
import { clearInMemoryHostState, setInMemoryHostState } from "../../src/api/v1/praxia/link/host-state.js";
import { handlePutAiModelSettings } from "../../src/api/v1/praxia/settings/ai-model-handlers.js";
import { handlePutWebSearchSettings } from "../../src/api/v1/praxia/settings/web-search-handlers.js";
import { handleExportBackup } from "../../src/api/v1/praxia/backup/handlers.js";
import {
  handleConnectGmail,
  handleConnectImap,
  handleConnectMicrosoft,
  handleDisconnectAccount,
} from "../../src/api/v1/praxia/mail/handlers.js";
import {
  handleGoogleOAuthCallback,
  handleGoogleOAuthStart,
  handleMicrosoftOAuthCallback,
  handleMicrosoftOAuthStart,
} from "../../src/api/v1/praxia/mail/oauth-handlers.js";
import { handleCreateMember } from "../../src/api/v1/praxia/members/handlers.js";
import { handleUpdateCabinet } from "../../src/api/v1/praxia/cabinet/handlers.js";
import { handleUpdateProfile } from "../../src/api/v1/praxia/profile/handlers.js";
import { handleCreateAgentDef, handleUpdateAgentDef } from "../../src/api/v1/praxia/agent-defs/handlers.js";
import {
  handleCreateTemplate,
  handleDeleteTemplate,
  handleUpdateTemplate,
} from "../../src/api/v1/praxia/templates/handlers.js";
import { LinkStore } from "../../src/persistence/link-store.js";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { makePraxiaCtx } from "./_fixtures.js";

const LINK_IDENTITY: PraxiaIdentity = { userId: 42, cabinetId: "cab-1", isAdmin: true, source: "link" };
const HOST_IDENTITY: PraxiaIdentity = { userId: 42, cabinetId: "cab-1", isAdmin: true };

function linkCtx() {
  const ctx = makePraxiaCtx(LINK_IDENTITY);
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  Object.assign(ctx, { linkStore: new LinkStore(db) });
  return ctx;
}

function expectForbidden(r: { ok: boolean; status: number }) {
  expect(r.ok).toBe(false);
  expect(r.status).toBe(403);
}

describe("garde hôte — un poste Link n'administre pas l'hôte", () => {
  beforeEach(() => setInMemoryHostState(null));
  afterEach(() => clearInMemoryHostState());

  it("routes /v1/link/host/* → 403 pour un jeton Link", async () => {
    const ctx = linkCtx();
    expectForbidden(await handleGetLinkHostStatus("valid-token", ctx));
    expectForbidden(await handleEnableLinkHost({ deviceName: "X" }, "valid-token", ctx));
    expectForbidden(await handleRegenerateLinkHostInvite("valid-token", ctx));
    expectForbidden(await handlePatchLinkHostChannels({ strictApproval: false }, "valid-token", ctx));
    expectForbidden(await handleListLinkHostDevices("valid-token", ctx));
    expectForbidden(await handleApproveLinkHostDevice("dev-1", "valid-token", ctx));
    expectForbidden(await handleRevokeLinkHostDevice("dev-1", "valid-token", ctx));
    expectForbidden(await handleListLinkHostAudit("valid-token", ctx));
  });

  it("PUT réglages modèle en ligne / recherche web → 403 pour un jeton Link", async () => {
    const ctx = linkCtx();
    expectForbidden(
      await handlePutAiModelSettings({ mode: "online", apiKey: "sk-or-v1-ATTACKERKEY0000abcd", consent: true }, "valid-token", ctx), // gitleaks:allow
    );
    expectForbidden(await handlePutWebSearchSettings({ provider: "duckduckgo" }, "valid-token", ctx));
  });

  it("export de la sauvegarde → 403 pour un jeton Link", async () => {
    expectForbidden(await handleExportBackup("valid-token", linkCtx()));
  });

  it("connexion / déconnexion de comptes mail → 403 pour un jeton Link", async () => {
    const ctx = linkCtx();
    expectForbidden(await handleConnectImap({}, "valid-token", ctx));
    expectForbidden(await handleConnectMicrosoft({}, "valid-token", ctx));
    expectForbidden(await handleConnectGmail({}, "valid-token", ctx));
    expectForbidden(await handleDisconnectAccount("acc-1", "valid-token", ctx));
  });

  it("OAuth mail (start Microsoft / Google) → 403 pour un jeton Link", async () => {
    const ctx = linkCtx();
    expectForbidden(await handleMicrosoftOAuthStart("valid-token", ctx));
    expectForbidden(await handleGoogleOAuthStart("valid-token", ctx));
  });

  it("callback OAuth sans auth : un state non émis par l'hôte ne crée aucun compte", async () => {
    const ctx = makePraxiaCtx(HOST_IDENTITY);
    const fetchImpl = (() => Promise.reject(new Error("aucun échange attendu"))) as unknown as typeof fetch;
    const before = ctx.mail.listAccounts({ cabinet_id: "cab-1" }).length;
    const ms = await handleMicrosoftOAuthCallback({ code: "c", state: "state-forge" }, ctx, { fetchImpl });
    const gg = await handleGoogleOAuthCallback({ code: "c", state: "state-forge" }, ctx, { fetchImpl });
    expect(ms.redirectTo).toMatch(/mail_error=/);
    expect(gg.redirectTo).toMatch(/mail_error=/);
    expect(ctx.mail.listAccounts({ cabinet_id: "cab-1" }).length).toBe(before);
  });

  it("membres, cabinet, profil du cabinet → 403 pour un jeton Link", async () => {
    const ctx = linkCtx();
    expectForbidden(await handleCreateMember({ name: "X", email: "x@y.fr", role: "admin" }, "valid-token", ctx));
    expectForbidden(await handleUpdateCabinet({ name: "Autre" }, "valid-token", ctx));
    expectForbidden(await handleUpdateProfile({ fullName: "Autre" }, "valid-token", ctx));
  });

  it("agents et modèles partagés du cabinet (écriture) → 403 pour un jeton Link", async () => {
    const ctx = linkCtx();
    expectForbidden(await handleCreateAgentDef({ name: "A", description: "d", system_prompt: "p" }, "valid-token", ctx));
    expectForbidden(await handleUpdateAgentDef("agent-1", { name: "A" }, "valid-token", ctx));
    expectForbidden(await handleCreateTemplate({ name: "M", body: "b" }, "valid-token", ctx));
    expectForbidden(await handleUpdateTemplate("tpl-1", { name: "M" }, "valid-token", ctx));
    expectForbidden(await handleDeleteTemplate("tpl-1", "valid-token", ctx));
  });

  it("l'hôte garde l'accès aux routes fermées au poste Link (pas de 403)", async () => {
    const ctx = makePraxiaCtx(HOST_IDENTITY);
    const outcomes = [
      await handleMicrosoftOAuthStart("valid-token", ctx),
      await handleGoogleOAuthStart("valid-token", ctx),
      await handleCreateMember({ name: "X", email: "x@y.fr", role: "admin" }, "valid-token", ctx),
      await handleUpdateCabinet({ name: "Autre" }, "valid-token", ctx),
      await handleUpdateProfile({ fullName: "Autre" }, "valid-token", ctx),
      await handleCreateAgentDef({ name: "A", description: "d", system_prompt: "p" }, "valid-token", ctx),
      await handleUpdateAgentDef("agent-1", { name: "A" }, "valid-token", ctx),
      await handleCreateTemplate({ name: "M", body: "b" }, "valid-token", ctx),
      await handleUpdateTemplate("tpl-1", { name: "M" }, "valid-token", ctx),
      await handleDeleteTemplate("tpl-1", "valid-token", ctx),
    ];
    for (const r of outcomes) expect(r.status).not.toBe(403);
  });

  it("l'hôte local garde l'accès (pas de 403)", async () => {
    const ctx = makePraxiaCtx(HOST_IDENTITY);
    const status = await handleGetLinkHostStatus("valid-token", ctx);
    expect(status.ok).toBe(true);
    const put = await handlePutWebSearchSettings({ provider: "duckduckgo" }, "valid-token", ctx);
    expect(put.status).not.toBe(403);
    const ai = await handlePutAiModelSettings({ mode: "local" }, "valid-token", ctx);
    expect(ai.status).not.toBe(403);
  });
});

describe("garde hôte — jeton d'appareil réel, canal Tailscale (sans en-tête proxied)", () => {
  const BRIDGE = "bridge-token-with-sufficient-length-for-auth";

  it("POST link/host/devices/:id/approve → 403 avec un jeton d'appareil, OK avec le jeton pont", async () => {
    const db = new Database(":memory:");
    db.exec(SCHEMA_SQL);
    const store = new LinkStore(db);
    const deviceToken = "device-token-with-sufficient-entropy-0001";
    const active = store.createPendingDevice({
      device_id: "dev-active",
      device_label: "Poste 2",
      license_sub: "sub",
      token_hash: createHash("sha256").update(deviceToken).digest("hex"),
    });
    store.approveDevice(active.id);
    const pending = store.createPendingDevice({
      device_id: "dev-intrus",
      device_label: "Intrus",
      license_sub: "sub",
      token_hash: createHash("sha256").update("other-token").digest("hex"),
    });

    const ctx = makePraxiaCtx();
    Object.assign(ctx, {
      auth: createProductionPraxiaAuth({ PRAXIA_BRIDGE_TOKEN: BRIDGE }, { linkStore: store }),
      linkStore: store,
    });

    const byDevice = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleApproveLinkHostDevice(pending.id, deviceToken, ctx),
    );
    expectForbidden(byDevice);
    expect(store.listDevices({ status: "pending" })).toHaveLength(1);

    const byHost = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleApproveLinkHostDevice(pending.id, BRIDGE, ctx),
    );
    expect(byHost.ok).toBe(true);
    db.close();
  });
});
