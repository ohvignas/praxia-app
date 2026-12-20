import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import Database from "better-sqlite3-multiple-ciphers";

import { createProductionPraxiaAuth, runWithRequestAuth } from "../../src/auth/request-auth.js";
import { LinkStore } from "../../src/persistence/link-store.js";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";

const BRIDGE_TOKEN = "secret-bridge-token-with-enough-runtime-entropy";
const DEVICE_TOKEN = "link-device-token-with-sufficient-entropy-for-tests";

function openLinkDb(): LinkStore {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA_SQL);
  db.prepare(
    "INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1', 'Cabinet', 0, '2026-01-01T00:00:00.000Z')",
  ).run();
  const store = new LinkStore(db);
  const tokenHash = createHash("sha256").update(DEVICE_TOKEN).digest("hex");
  store.createPendingDevice({
    device_id: "device-proxy-test",
    device_label: "Test",
    license_sub: "sub_test",
    license_seat: 1,
    token_hash: tokenHash,
  });
  const pending = store.listDevices({ status: "pending" });
  store.approveDevice(pending[0]!.id);
  return store;
}

describe("createProductionPraxiaAuth — scoped bridge", () => {
  it("rejects bridge token from non-localhost remoteAddress", async () => {
    const auth = createProductionPraxiaAuth({ PRAXIA_BRIDGE_TOKEN: BRIDGE_TOKEN });

    await expect(
      runWithRequestAuth({ remoteAddress: "192.168.1.1" }, () => auth.verifyBearer(BRIDGE_TOKEN)),
    ).resolves.toBeNull();
  });

  it("accepts bridge token from 127.0.0.1", async () => {
    const auth = createProductionPraxiaAuth({ PRAXIA_BRIDGE_TOKEN: BRIDGE_TOKEN });

    await expect(
      runWithRequestAuth({ remoteAddress: "127.0.0.1" }, () => auth.verifyBearer(BRIDGE_TOKEN)),
    ).resolves.toEqual({
      userId: 42,
      cabinetId: "cab-1",
      isAdmin: true,
    });
  });

  it("rejects bridge token when request is LAN-proxied", async () => {
    const auth = createProductionPraxiaAuth({ PRAXIA_BRIDGE_TOKEN: BRIDGE_TOKEN });

    await expect(
      runWithRequestAuth(
        { remoteAddress: "127.0.0.1", linkProxied: true },
        () => auth.verifyBearer(BRIDGE_TOKEN),
      ),
    ).resolves.toBeNull();
  });

  it("accepts device token when request is LAN-proxied", async () => {
    const store = openLinkDb();
    const auth = createProductionPraxiaAuth(
      { PRAXIA_BRIDGE_TOKEN: BRIDGE_TOKEN },
      { linkStore: store },
    );

    await expect(
      runWithRequestAuth(
        { remoteAddress: "127.0.0.1", linkProxied: true },
        () => auth.verifyBearer(DEVICE_TOKEN),
      ),
    ).resolves.toEqual({
      userId: 42,
      cabinetId: "cab-1",
      isAdmin: true,
      source: "link",
    });
  });
});
