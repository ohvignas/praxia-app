import { createHash, createHmac, randomBytes } from "node:crypto";
import type { Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";

import { createProductionPraxiaAuth, runWithRequestAuth } from "../../src/auth/request-auth.js";
import { buildPairProof } from "../../src/api/v1/praxia/link/pair-proof.js";
import {
  handleApproveLinkHostDevice,
  handleEnableLinkHost,
  handleLinkPair,
  handleLinkPing,
  handleRegenerateLinkHostInvite,
} from "../../src/api/v1/praxia/link/handlers.js";
import {
  getPairAttemptCountForTests,
  pairRateLimitMiddleware,
  resetPairRateLimitForTests,
} from "../../src/api/v1/praxia/link/pair-rate-limit.js";
import {
  clearInMemoryHostState,
  generateHostInvite,
  setInMemoryHostState,
} from "../../src/api/v1/praxia/link/host-state.js";
import type { PraxiaHandlerContext } from "../../src/api/v1/praxia/context.js";
import { LinkStore } from "../../src/persistence/link-store.js";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";

const BRIDGE_TOKEN = "bridge-token-with-sufficient-length-for-auth";

function makeTestLicenseKey(sub: string, seat: number, email = "avocat@cabinet.fr"): string {
  const payload = { v: 1, email, sub, seat, iat: Math.floor(Date.now() / 1000) };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", "test-secret").update(encoded).digest("base64url");
  return `lic_${encoded}.${sig}`;
}

function openLinkDb(): { db: Database.Database; store: LinkStore } {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA_SQL);
  db.prepare(
    "INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1', 'Cabinet', 0, '2026-01-01T00:00:00.000Z')",
  ).run();
  return { db, store: new LinkStore(db) };
}

function enabledHostState(strictApproval: boolean) {
  const invite = generateHostInvite();
  setInMemoryHostState({
    enabled: true,
    deviceName: "Mac Studio",
    channels: { tailscale: true, lan: false },
    strictApproval,
    invite: {
      code: invite.inviteCode,
      expiresAt: invite.expiresAt,
      tokenHash: invite.tokenHash,
    },
  });
  return invite;
}

function makeLinkCtx(store: LinkStore, hostLicenseKey: string): PraxiaHandlerContext {
  const auth = createProductionPraxiaAuth(
    { PRAXIA_BRIDGE_TOKEN: BRIDGE_TOKEN },
    { linkStore: store },
  );
  return {
    auth,
    audit: { log: () => Promise.resolve() },
    cases: {
      create: () => Promise.reject(new Error("not used")),
      list: () => Promise.resolve({ data: [], next_cursor: null }),
      get: () => Promise.resolve(null),
      update: () => Promise.resolve(null),
      updateWorkflowStatus: () => Promise.resolve(null),
      delete: () => Promise.resolve(false),
      audit: () => Promise.resolve([]),
    },
    agents: {
      list: () => Promise.resolve([]),
      startRun: () => Promise.reject(new Error("not used")),
    },
    score: {
      computeCurrent: () =>
        Promise.resolve({
          score: 0,
          computed_at: new Date().toISOString(),
          period: "month",
          breakdown: {},
        }),
    },
    health: {
      check: () =>
        Promise.resolve({
          status: "ok",
          checks: [],
          generated_at: new Date().toISOString(),
        }),
    },
    linkStore: store,
    resolveHostLicenseKey: () => hostLicenseKey,
  };
}

describe("link handlers", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), "praxia-link-handlers-"));
    setInMemoryHostState(null);
    resetPairRateLimitForTests();
  });

  afterEach(() => {
    clearInMemoryHostState();
    resetPairRateLimitForTests();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("POST /v1/link/pair rejects mismatched sub", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_host", 1);
    const clientKey = makeTestLicenseKey("sub_client", 2);
    const invite = enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);

    const { sub, seat, proof } = buildPairProof({
      licenseKey: clientKey,
      deviceId: "device-abc",
      nonce: "nonce-12345678",
    });

    const result = handleLinkPair(
      {
        inviteCode: invite.inviteCode,
        deviceId: "device-abc",
        deviceLabel: "MacBook Pro",
        sub,
        seat,
        nonce: "nonce-12345678",
        proof,
      },
      ctx,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(403);
      expect(result.body.error.message).toBe("invalid_proof");
    }
    db.close();
  });

  it("strict mode → pending until approve", async () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_shared", 1);
    const invite = enabledHostState(true);
    const ctx = makeLinkCtx(store, hostKey);

    const deviceId = "device-strict-1";
    const nonce = "nonce-strict-12";
    const { sub, seat, proof } = buildPairProof({ licenseKey: hostKey, deviceId, nonce });

    const paired = handleLinkPair(
      {
        inviteCode: invite.inviteCode,
        deviceId,
        deviceLabel: "MacBook Air",
        sub,
        seat,
        nonce,
        proof,
      },
      ctx,
    );

    expect(paired.ok).toBe(true);
    if (paired.ok) {
      expect(paired.status).toBe(201);
      expect(paired.body.status).toBe("pending");
      expect(paired.body.deviceToken.length).toBeGreaterThan(20);
    }

    const pending = store.listDevices({ status: "pending" });
    expect(pending).toHaveLength(1);

    const pingBefore = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleLinkPing(paired.ok ? paired.body.deviceToken : "", ctx),
    );
    expect(pingBefore.ok).toBe(false);

    const approved = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleApproveLinkHostDevice(pending[0]!.id, BRIDGE_TOKEN, ctx),
    );
    expect(approved.ok).toBe(true);

    const pingAfter = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleLinkPing(paired.ok ? paired.body.deviceToken : "", ctx),
    );
    expect(pingAfter.ok).toBe(true);
    if (pingAfter.ok) {
      expect(pingAfter.body.ok).toBe(true);
      expect(pingAfter.body.version).toBe("0.1.0");
    }

    db.close();
  });

  it("multi-seat pair with different keys, same sub → pending (approbation hôte)", () => {
    const { db, store } = openLinkDb();
    const sharedSub = "sub_cabinet_multi";
    const hostKey = makeTestLicenseKey(sharedSub, 1);
    const clientKey = makeTestLicenseKey(sharedSub, 2);
    const invite = enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);

    const deviceId = "device-multiseat-1";
    const nonce = "nonce-multiseat1";
    const { sub, seat, proof } = buildPairProof({ licenseKey: clientKey, deviceId, nonce });

    const paired = handleLinkPair(
      {
        inviteCode: invite.inviteCode,
        deviceId,
        deviceLabel: "MacBook Pro siège 2",
        sub,
        seat,
        nonce,
        proof,
      },
      ctx,
    );

    // H1 : une preuve « faible » (clé d'un autre siège) ne prouve rien → jamais
    // d'approbation automatique, même si l'hôte a désactivé le mode strict.
    expect(paired.ok).toBe(true);
    if (paired.ok) {
      expect(paired.body.status).toBe("pending");
    }

    const audit = store.listAudit();
    expect(audit.some((e) => e.event_type === "pair_requested")).toBe(true);

    db.close();
  });

  it("re-pairing same deviceId revokes old device", async () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_repair", 1);
    const invite = enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);

    const deviceId = "device-repair-1";
    const nonce1 = "nonce-repair-001";
    const nonce2 = "nonce-repair-002";
    const proof1 = buildPairProof({ licenseKey: hostKey, deviceId, nonce: nonce1 });
    const proof2 = buildPairProof({ licenseKey: hostKey, deviceId, nonce: nonce2 });

    const first = handleLinkPair(
      {
        inviteCode: invite.inviteCode,
        deviceId,
        deviceLabel: "Premier appairage",
        sub: proof1.sub,
        seat: proof1.seat,
        nonce: nonce1,
        proof: proof1.proof,
      },
      ctx,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    // Invitation à usage unique : un nouvel appairage exige une nouvelle invitation.
    const invite2 = enabledHostState(false);
    const second = handleLinkPair(
      {
        inviteCode: invite2.inviteCode,
        deviceId,
        deviceLabel: "Second appairage",
        sub: proof2.sub,
        seat: proof2.seat,
        nonce: nonce2,
        proof: proof2.proof,
      },
      ctx,
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    const oldPing = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleLinkPing(first.body.deviceToken, ctx),
    );
    expect(oldPing.ok).toBe(false);

    const newPing = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleLinkPing(second.body.deviceToken, ctx),
    );
    expect(newPing.ok).toBe(true);

    db.close();
  });

  it("ping does not flood audit", async () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_audit", 1);
    const invite = enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);

    const deviceId = "device-audit-1";
    const nonce = "nonce-audit-001";
    const { sub, seat, proof } = buildPairProof({ licenseKey: hostKey, deviceId, nonce });

    const paired = handleLinkPair(
      {
        inviteCode: invite.inviteCode,
        deviceId,
        deviceLabel: "Audit test",
        sub,
        seat,
        nonce,
        proof,
      },
      ctx,
    );
    expect(paired.ok).toBe(true);
    if (!paired.ok) return;

    for (let i = 0; i < 3; i += 1) {
      const ping = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
        handleLinkPing(paired.body.deviceToken, ctx),
      );
      expect(ping.ok).toBe(true);
    }

    const connectedEvents = store
      .listAudit(100)
      .filter((e) => e.event_type === "client_connected" && e.device_id === deviceId);
    expect(connectedEvents.length).toBeLessThanOrEqual(1);

    db.close();
  });

  it("GET /v1/link/ping with device token works when device is active", async () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_ping", 1);
    const invite = enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);

    const deviceId = "device-ping-1";
    const nonce = randomBytes(16).toString("base64url");
    const { sub, seat, proof } = buildPairProof({ licenseKey: hostKey, deviceId, nonce });

    const paired = handleLinkPair(
      {
        inviteCode: invite.inviteCode,
        deviceId,
        deviceLabel: "Poste test",
        sub,
        seat,
        nonce,
        proof,
      },
      ctx,
    );

    expect(paired.ok).toBe(true);
    if (!paired.ok) return;

    const ping = await runWithRequestAuth({ remoteAddress: "100.64.0.1" }, () =>
      handleLinkPing(paired.body.deviceToken, ctx),
    );
    expect(ping.ok).toBe(true);
    if (ping.ok) expect(ping.body.version).toBe("0.1.0");

    db.close();
  });

  it("pair response includes lanUrl from host state when env unset", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_lanurl", 1);
    const invite = generateHostInvite();
    setInMemoryHostState({
      enabled: true,
      deviceName: "Mac Studio",
      channels: { tailscale: false, lan: true },
      strictApproval: false,
      invite: {
        code: invite.inviteCode,
        expiresAt: invite.expiresAt,
        tokenHash: invite.tokenHash,
      },
      lanUrl: "https://192.168.1.50:8443",
      lan: { certFingerprint: "test-cert-pin" },
    });
    const ctx = makeLinkCtx(store, hostKey);

    const deviceId = "device-lanurl-1";
    const nonce = "nonce-lanurl01";
    const { sub, seat, proof } = buildPairProof({ licenseKey: hostKey, deviceId, nonce });

    const prevLanUrl = process.env.PRAXIA_LINK_LAN_URL;
    delete process.env.PRAXIA_LINK_LAN_URL;

    try {
      const paired = handleLinkPair(
        {
          inviteCode: invite.inviteCode,
          deviceId,
          deviceLabel: "Client LAN",
          sub,
          seat,
          nonce,
          proof,
        },
        ctx,
      );

      expect(paired.ok).toBe(true);
      if (paired.ok) {
        expect(paired.body.hostUrls?.lan).toBe("https://192.168.1.50:8443");
        expect(paired.body.certPin).toBe("test-cert-pin");
      }
    } finally {
      if (prevLanUrl !== undefined) {
        process.env.PRAXIA_LINK_LAN_URL = prevLanUrl;
      }
    }

    db.close();
  });

  it("rate limit ignore l'en-tête x-praxia-link-client-ip forgé (boucle locale)", async () => {
    const app = express();
    app.use(express.json());
    app.set("trust proxy", false);
    app.post("/v1/link/pair", pairRateLimitMiddleware, (_req, res) => {
      res.status(201).json({ ok: true });
    });

    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const post = (i: number) =>
      fetch(`${baseUrl}/v1/link/pair`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-praxia-link-proxied": "1",
          // Un membre du tailnet change l'IP déclarée à chaque essai.
          "x-praxia-link-client-ip": `10.0.0.${i + 1}`,
        },
        body: JSON.stringify({ attempt: i }),
      });

    try {
      resetPairRateLimitForTests();
      for (let i = 0; i < 5; i += 1) {
        expect((await post(i)).status).toBe(201);
      }
      expect(getPairAttemptCountForTests("10.0.0.1")).toBe(0);
      expect(getPairAttemptCountForTests("127.0.0.1")).toBe(5);
      expect((await post(5)).status).toBe(429);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });

  it("rate limit blocks 6th pair attempt", async () => {
    const app = express();
    app.use(express.json());
    app.set("trust proxy", false);
    app.post("/v1/link/pair", pairRateLimitMiddleware, (_req, res) => {
      res.status(201).json({ ok: true });
    });

    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      for (let i = 0; i < 5; i += 1) {
        const res = await fetch(`${baseUrl}/v1/link/pair`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ attempt: i }),
        });
        expect(res.status).toBe(201);
      }

      expect(getPairAttemptCountForTests("127.0.0.1")).toBe(5);

      const blocked = await fetch(`${baseUrl}/v1/link/pair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attempt: 5 }),
      });
      expect(blocked.status).toBe(429);
      const body = (await blocked.json()) as { error: { type: string } };
      expect(body.error.type).toBe("rate_limit_error");
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});

describe("link pair — durcissement H1", () => {
  beforeEach(() => {
    setInMemoryHostState(null);
    resetPairRateLimitForTests();
  });

  afterEach(() => {
    clearInMemoryHostState();
    resetPairRateLimitForTests();
  });

  function pairBody(inviteCode: string, deviceId: string, key: string, extra: Record<string, unknown> = {}) {
    const nonce = randomBytes(12).toString("base64url");
    const { sub, seat, proof } = buildPairProof({ licenseKey: key, deviceId, nonce });
    return { inviteCode, deviceId, deviceLabel: "Poste", sub, seat, nonce, proof, ...extra };
  }

  it("invitation réutilisée → refus", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_once", 1);
    const invite = enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);

    const first = handleLinkPair(pairBody(invite.inviteCode, "device-once-1", hostKey), ctx);
    expect(first.ok).toBe(true);

    const second = handleLinkPair(pairBody(invite.inviteCode, "device-once-2", hostKey), ctx);
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.status).toBe(403);
      expect(second.body.error.message).toBe("invalid_invite");
    }
    expect(store.listDevices()).toHaveLength(1);
    db.close();
  });

  it("invitation expirée → refus", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_exp", 1);
    const invite = generateHostInvite(-1000);
    setInMemoryHostState({
      enabled: true,
      deviceName: "Mac",
      channels: { tailscale: true, lan: false },
      strictApproval: false,
      invite: { code: invite.inviteCode, expiresAt: invite.expiresAt, tokenHash: invite.tokenHash },
    });
    const r = handleLinkPair(pairBody(invite.inviteCode, "device-exp-1", hostKey), makeLinkCtx(store, hostKey));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.body.error.message).toBe("invite_expired");
    db.close();
  });

  // Relecture 2026-11 : une invitation de 7 jours émise AVANT la mise à jour ne doit plus valoir.
  function hostStateWithExpiry(expiresInMs: number) {
    const invite = generateHostInvite(expiresInMs);
    setInMemoryHostState({
      enabled: true,
      deviceName: "Mac",
      channels: { tailscale: true, lan: false },
      strictApproval: false,
      invite: { code: invite.inviteCode, expiresAt: invite.expiresAt, tokenHash: invite.tokenHash },
    });
    return invite;
  }

  it("invitation expirant dans 6 jours (ancienne durée) → refus invite_expired", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_old7d", 1);
    const invite = hostStateWithExpiry(6 * 24 * 60 * 60 * 1000);
    const r = handleLinkPair(
      pairBody(invite.inviteCode, "device-old-1", hostKey, { inviteToken: invite.inviteToken }),
      makeLinkCtx(store, hostKey),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.body.error.message).toBe("invite_expired");
    expect(store.listDevices()).toHaveLength(0);
    db.close();
  });

  it("invitation expirant dans 10 min → appairage OK", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_10min", 1);
    const invite = hostStateWithExpiry(10 * 60 * 1000);
    const r = handleLinkPair(pairBody(invite.inviteCode, "device-10m-1", hostKey), makeLinkCtx(store, hostKey));
    expect(r.ok).toBe(true);
    db.close();
  });

  it("mauvais code sur une invitation expirée → invalid_invite (l'expiration ne fuit pas)", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_leak", 1);
    hostStateWithExpiry(6 * 24 * 60 * 60 * 1000);
    const r = handleLinkPair(pairBody("DEADBEEF", "device-leak-1", hostKey), makeLinkCtx(store, hostKey));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.body.error.message).toBe("invalid_invite");
    db.close();
  });

  it("invitation générée par le serveur : durée courte (15 min)", () => {
    const invite = generateHostInvite();
    const ttl = Date.parse(invite.expiresAt) - Date.now();
    expect(ttl).toBeLessThanOrEqual(15 * 60 * 1000);
    expect(ttl).toBeGreaterThan(14 * 60 * 1000);
  });

  it("mode hôte activé sans préciser strictApproval → approbation manuelle par défaut", async () => {
    const { db, store } = openLinkDb();
    const ctx = makeLinkCtx(store, makeTestLicenseKey("sub_def", 1));
    const r = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleEnableLinkHost({ deviceName: "Mac" }, BRIDGE_TOKEN, ctx),
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.strictApproval).toBe(true);
    db.close();
  });

  it("preuve faible en mode non strict → en attente (pas d'approbation automatique)", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_weak", 1);
    const invite = enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);
    const r = handleLinkPair(
      {
        inviteCode: invite.inviteCode,
        deviceId: "device-weak-1",
        deviceLabel: "Intrus",
        sub: "sub_weak",
        seat: 3,
        nonce: "nonce-weak-0001",
        proof: "aaaaaaaaaaaaaaaa",
      },
      ctx,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.status).toBe("pending");
    expect(store.listDevices({ status: "active" })).toHaveLength(0);
    db.close();
  });

  it("jeton d'invitation fourni : faux → refus ; juste → approbation possible", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_tok", 1);
    const clientKey = makeTestLicenseKey("sub_tok", 2);
    const invite = enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);

    const wrong = handleLinkPair(
      pairBody(invite.inviteCode, "device-tok-1", clientKey, { inviteToken: "x".repeat(43) }),
      ctx,
    );
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.body.error.message).toBe("invalid_invite");

    const right = handleLinkPair(
      pairBody(invite.inviteCode, "device-tok-1", clientKey, { inviteToken: invite.inviteToken }),
      ctx,
    );
    expect(right.ok).toBe(true);
    if (right.ok) expect(right.body.status).toBe("active");
    db.close();
  });

  it("ré-appairage en attente : l'ancien poste reste actif jusqu'à l'approbation", async () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_keep", 1);
    const ctx = makeLinkCtx(store, hostKey);
    const deviceId = "device-keep-1";

    const first = handleLinkPair(pairBody(enabledHostState(false).inviteCode, deviceId, hostKey), ctx);
    expect(first.ok && first.body.status).toBe("active");
    if (!first.ok) return;

    const second = handleLinkPair(pairBody(enabledHostState(true).inviteCode, deviceId, hostKey), ctx);
    expect(second.ok && second.body.status).toBe("pending");
    if (!second.ok) return;

    const oldPing = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleLinkPing(first.body.deviceToken, ctx),
    );
    expect(oldPing.ok).toBe(true);

    const pendingRow = store.listDevices({ status: "pending" })[0]!;
    const approved = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleApproveLinkHostDevice(pendingRow.id, BRIDGE_TOKEN, ctx),
    );
    expect(approved.ok).toBe(true);

    const oldPingAfter = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleLinkPing(first.body.deviceToken, ctx),
    );
    expect(oldPingAfter.ok).toBe(false);
    db.close();
  });

  it("plafond global d'échecs : verrou même avec le bon code, quel que soit l'émetteur", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_lock", 1);
    const invite = enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);

    for (let i = 0; i < 20; i += 1) {
      const bad = handleLinkPair(pairBody("DEADBEEF", `device-bf-${i}`, hostKey), ctx);
      expect(bad.ok).toBe(false);
    }

    const locked = handleLinkPair(pairBody(invite.inviteCode, "device-legit", hostKey), ctx);
    expect(locked.ok).toBe(false);
    if (!locked.ok) {
      expect(locked.status).toBe(403);
      expect(locked.body.error.message).toBe("pairing_locked");
    }
    expect(store.listDevices()).toHaveLength(0);
    db.close();
  });

  // Déni de service (relecture 2026-11) : le verrou ne vaut que pour l'invitation courante.
  function burnInvite(ctx: PraxiaHandlerContext, hostKey: string) {
    for (let i = 0; i < 20; i += 1) {
      handleLinkPair(pairBody("DEADBEEF", `device-bf-${i}`, hostKey), ctx);
    }
  }

  it("régénération par l'hôte → le verrou tombe, la nouvelle invitation fonctionne", async () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_regen", 1);
    enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);
    burnInvite(ctx, hostKey);

    const regen = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleRegenerateLinkHostInvite(BRIDGE_TOKEN, ctx),
    );
    expect(regen.ok).toBe(true);
    if (!regen.ok) return;

    const paired = handleLinkPair(pairBody(regen.body.invite.code, "device-legit", hostKey), ctx);
    expect(paired.ok).toBe(true);
    if (paired.ok) expect(paired.body.status).toBe("active");
    db.close();
  });

  it("nouvelle invitation écrite par le bureau (fichier d'état) → le verrou tombe aussi", () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_regen_file", 1);
    enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);
    burnInvite(ctx, hostKey);

    const fresh = enabledHostState(false); // ce qu'écrit praxia:link-host-regenerate-invite
    const paired = handleLinkPair(pairBody(fresh.inviteCode, "device-legit", hostKey), ctx);
    expect(paired.ok).toBe(true);
    db.close();
  });

  it("un poste Link ne peut pas lever le verrou (régénération → 403, toujours verrouillé)", async () => {
    const { db, store } = openLinkDb();
    const hostKey = makeTestLicenseKey("sub_regen_link", 1);
    const invite = enabledHostState(false);
    const ctx = makeLinkCtx(store, hostKey);
    const deviceToken = "device-token-with-sufficient-entropy-regen1";
    const row = store.createPendingDevice({
      device_id: "device-link-1",
      device_label: "Poste 2",
      license_sub: "sub_regen_link",
      token_hash: createHash("sha256").update(deviceToken).digest("hex"),
    });
    store.approveDevice(row.id);
    burnInvite(ctx, hostKey);

    const regen = await runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () =>
      handleRegenerateLinkHostInvite(deviceToken, ctx),
    );
    expect(regen.ok).toBe(false);
    if (!regen.ok) expect(regen.status).toBe(403);

    const still = handleLinkPair(pairBody(invite.inviteCode, "device-legit", hostKey), ctx);
    expect(still.ok).toBe(false);
    if (!still.ok) expect(still.body.error.message).toBe("pairing_locked");
    db.close();
  });
});

