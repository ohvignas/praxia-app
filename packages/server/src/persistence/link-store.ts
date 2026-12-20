import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export type LinkDeviceStatus = "pending" | "active" | "revoked";

export interface LinkPairedDevice {
  id: string;
  device_id: string;
  device_label: string;
  license_sub: string;
  license_seat: number | null;
  license_email_hash: string | null;
  tailscale_login: string | null;
  token_hash: string;
  status: LinkDeviceStatus;
  paired_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
}

export interface CreatePendingDeviceInput {
  device_id: string;
  device_label: string;
  license_sub: string;
  token_hash: string;
  license_seat?: number | null;
  license_email_hash?: string | null;
  tailscale_login?: string | null;
  id?: string;
  paired_at?: string;
}

export interface LinkAuditEntry {
  id: number;
  event_type: string;
  device_id: string | null;
  detail: string | null;
  created_at: string;
}

const DEVICE_COLUMNS =
  "id, device_id, device_label, license_sub, license_seat, license_email_hash, tailscale_login, token_hash, status, paired_at, last_seen_at, revoked_at";

export class LinkStore {
  constructor(private readonly db: DatabaseType) {}

  createPendingDevice(input: CreatePendingDeviceInput): LinkPairedDevice {
    const id = input.id ?? randomUUID();
    const paired_at = input.paired_at ?? new Date().toISOString();
    const license_seat = input.license_seat ?? null;
    const license_email_hash = input.license_email_hash ?? null;
    const tailscale_login = input.tailscale_login ?? null;
    this.db
      .prepare(
        `INSERT INTO link_paired_device (${DEVICE_COLUMNS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        input.device_id,
        input.device_label,
        input.license_sub,
        license_seat,
        license_email_hash,
        tailscale_login,
        input.token_hash,
        "pending",
        paired_at,
        null,
        null,
      );
    return {
      id,
      device_id: input.device_id,
      device_label: input.device_label,
      license_sub: input.license_sub,
      license_seat,
      license_email_hash,
      tailscale_login,
      token_hash: input.token_hash,
      status: "pending",
      paired_at,
      last_seen_at: null,
      revoked_at: null,
    };
  }

  approveDevice(id: string): LinkPairedDevice | null {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE link_paired_device SET status = 'active', paired_at = ? WHERE id = ? AND status = 'pending'`,
      )
      .run(now, id);
    if (res.changes === 0) return null;
    return this.getDeviceById(id);
  }

  revokeDevice(id: string): LinkPairedDevice | null {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE link_paired_device SET status = 'revoked', revoked_at = ? WHERE id = ? AND status != 'revoked'`,
      )
      .run(now, id);
    if (res.changes === 0) return null;
    return this.getDeviceById(id);
  }

  listDevices(filter?: { status?: string }): LinkPairedDevice[] {
    if (filter?.status) {
      return this.db
        .prepare(
          `SELECT ${DEVICE_COLUMNS} FROM link_paired_device WHERE status = ? ORDER BY paired_at DESC, id DESC`,
        )
        .all(filter.status) as LinkPairedDevice[];
    }
    return this.db
      .prepare(`SELECT ${DEVICE_COLUMNS} FROM link_paired_device ORDER BY paired_at DESC, id DESC`)
      .all() as LinkPairedDevice[];
  }

  findByTokenHash(tokenHash: string): LinkPairedDevice | null {
    return (
      (this.db
        .prepare(
          `SELECT ${DEVICE_COLUMNS} FROM link_paired_device WHERE token_hash = ? AND status = 'active' LIMIT 1`,
        )
        .get(tokenHash) as LinkPairedDevice | undefined) ?? null
    );
  }

  findByDeviceId(deviceId: string): LinkPairedDevice | null {
    return (
      (this.db
        .prepare(
          `SELECT ${DEVICE_COLUMNS} FROM link_paired_device WHERE device_id = ? AND status != 'revoked' ORDER BY paired_at DESC, id DESC LIMIT 1`,
        )
        .get(deviceId) as LinkPairedDevice | undefined) ?? null
    );
  }

  touchLastSeen(deviceId: string): boolean {
    const res = this.db
      .prepare(`UPDATE link_paired_device SET last_seen_at = ? WHERE device_id = ? AND status = 'active'`)
      .run(new Date().toISOString(), deviceId);
    return res.changes > 0;
  }

  appendAudit(event_type: string, device_id?: string, detail?: string): LinkAuditEntry {
    const created_at = new Date().toISOString();
    const res = this.db
      .prepare(`INSERT INTO link_audit (event_type, device_id, detail, created_at) VALUES (?,?,?,?)`)
      .run(event_type, device_id ?? null, detail ?? null, created_at);
    return {
      id: Number(res.lastInsertRowid),
      event_type,
      device_id: device_id ?? null,
      detail: detail ?? null,
      created_at,
    };
  }

  /** Invitation à usage unique : marque l'invitation (empreinte de son jeton) comme consommée. */
  markInviteConsumed(inviteTokenHash: string, device_id?: string): void {
    this.appendAudit("invite_consumed", device_id, inviteTokenHash);
  }

  isInviteConsumed(inviteTokenHash: string): boolean {
    return (
      this.db
        .prepare(`SELECT 1 FROM link_audit WHERE event_type = 'invite_consumed' AND detail = ? LIMIT 1`)
        .get(inviteTokenHash) !== undefined
    );
  }

  listAudit(limit = 50): LinkAuditEntry[] {
    return this.db
      .prepare(
        `SELECT id, event_type, device_id, detail, created_at FROM link_audit ORDER BY id DESC LIMIT ?`,
      )
      .all(limit) as LinkAuditEntry[];
  }

  private getDeviceById(id: string): LinkPairedDevice | null {
    return (
      (this.db
        .prepare(`SELECT ${DEVICE_COLUMNS} FROM link_paired_device WHERE id = ? LIMIT 1`)
        .get(id) as LinkPairedDevice | undefined) ?? null
    );
  }
}
