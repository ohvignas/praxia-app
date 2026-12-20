import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { LinkStore } from "../../src/persistence/link-store.js";

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-linkstore-"));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function openDb() {
  return openPraxiaDb({ path: join(dataDir, "praxia.db"), key: randomBytes(32) });
}

describe("LinkStore", () => {
  it("creates pending device, approves to active, and lists by status", () => {
    const db = openDb();
    const store = new LinkStore(db);

    const pending = store.createPendingDevice({
      id: "dev-1",
      device_id: "fp-abc",
      device_label: "MacBook Pro",
      license_sub: "sub_123",
      token_hash: "a".repeat(64),
      license_seat: 2,
    });
    expect(pending.status).toBe("pending");
    expect(pending.paired_at).toBeTruthy();

    const active = store.approveDevice("dev-1");
    expect(active?.status).toBe("active");
    expect(active?.paired_at).toBeTruthy();

    expect(store.listDevices({ status: "pending" })).toHaveLength(0);
    expect(store.listDevices({ status: "active" }).map((d) => d.id)).toEqual(["dev-1"]);
    expect(store.listDevices()).toHaveLength(1);

    db.close();
  });

  it("revokes an active device", () => {
    const db = openDb();
    const store = new LinkStore(db);

    store.createPendingDevice({
      id: "dev-2",
      device_id: "fp-def",
      device_label: "iMac",
      license_sub: "sub_456",
      token_hash: "b".repeat(64),
    });
    store.approveDevice("dev-2");

    const revoked = store.revokeDevice("dev-2");
    expect(revoked?.status).toBe("revoked");
    expect(revoked?.revoked_at).toBeTruthy();
    expect(store.listDevices({ status: "active" })).toHaveLength(0);
    expect(store.listDevices({ status: "revoked" })).toHaveLength(1);

    db.close();
  });

  it("findByTokenHash returns only active devices", () => {
    const db = openDb();
    const store = new LinkStore(db);
    const tokenHash = "c".repeat(64);

    store.createPendingDevice({
      id: "dev-pending",
      device_id: "fp-pending",
      device_label: "Pending Mac",
      license_sub: "sub_p",
      token_hash: tokenHash,
    });
    expect(store.findByTokenHash(tokenHash)).toBeNull();

    store.createPendingDevice({
      id: "dev-active",
      device_id: "fp-active",
      device_label: "Active Mac",
      license_sub: "sub_a",
      token_hash: tokenHash,
    });
    store.approveDevice("dev-active");
    expect(store.findByTokenHash(tokenHash)?.id).toBe("dev-active");

    store.revokeDevice("dev-active");
    expect(store.findByTokenHash(tokenHash)).toBeNull();

    db.close();
  });

  it("appends audit entries", () => {
    const db = openDb();
    const store = new LinkStore(db);

    const entry = store.appendAudit("pair_requested", "fp-abc", '{"channel":"tailscale"}');
    expect(entry.id).toBeGreaterThan(0);
    expect(entry.event_type).toBe("pair_requested");
    expect(entry.device_id).toBe("fp-abc");
    expect(entry.detail).toBe('{"channel":"tailscale"}');
    expect(entry.created_at).toBeTruthy();

    store.appendAudit("pair_approved", "fp-abc");
    const audit = store.listAudit();
    expect(audit).toHaveLength(2);
    expect(audit[0]?.event_type).toBe("pair_approved");

    db.close();
  });

  it("findByDeviceId returns most recent non-revoked device", () => {
    const db = openDb();
    const store = new LinkStore(db);

    store.createPendingDevice({
      id: "dev-old",
      device_id: "fp-same",
      device_label: "Old Mac",
      license_sub: "sub_same",
      token_hash: "e".repeat(64),
      paired_at: "2026-01-01T00:00:00.000Z",
    });
    store.approveDevice("dev-old");
    store.revokeDevice("dev-old");

    store.createPendingDevice({
      id: "dev-new",
      device_id: "fp-same",
      device_label: "New Mac",
      license_sub: "sub_same",
      token_hash: "f".repeat(64),
      paired_at: "2026-02-01T00:00:00.000Z",
    });
    store.approveDevice("dev-new");

    expect(store.findByDeviceId("fp-same")?.id).toBe("dev-new");
    store.revokeDevice("dev-new");
    expect(store.findByDeviceId("fp-same")).toBeNull();

    db.close();
  });

  it("touchLastSeen updates last_seen_at for active device", () => {
    const db = openDb();
    const store = new LinkStore(db);

    store.createPendingDevice({
      id: "dev-touch",
      device_id: "fp-touch",
      device_label: "Touch Mac",
      license_sub: "sub_t",
      token_hash: "d".repeat(64),
    });
    expect(store.touchLastSeen("fp-touch")).toBe(false);

    store.approveDevice("dev-touch");
    expect(store.touchLastSeen("fp-touch")).toBe(true);
    const device = store.findByTokenHash("d".repeat(64));
    expect(device?.last_seen_at).toBeTruthy();

    db.close();
  });
});
