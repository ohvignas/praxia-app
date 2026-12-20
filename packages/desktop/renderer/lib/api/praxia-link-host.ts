import { apiFetch } from "./client";

export interface LinkPairedDeviceDto {
  id: string;
  device_id: string;
  device_label: string;
  license_sub: string;
  license_seat: number | null;
  status: "pending" | "active" | "revoked";
  paired_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
}

export interface LinkAuditEntryDto {
  id: number;
  event_type: string;
  device_id: string | null;
  detail: string | null;
  created_at: string;
}

export async function fetchLinkHostDevices(): Promise<{ devices: LinkPairedDeviceDto[] }> {
  return apiFetch("/v1/link/host/devices");
}

export async function revokeLinkHostDevice(deviceId: string): Promise<{ device: LinkPairedDeviceDto }> {
  return apiFetch(`/v1/link/host/devices/${encodeURIComponent(deviceId)}`, { method: "DELETE" });
}

export async function approveLinkHostDevice(deviceId: string): Promise<{ device: LinkPairedDeviceDto }> {
  return apiFetch(`/v1/link/host/devices/${encodeURIComponent(deviceId)}/approve`, { method: "POST" });
}

export async function fetchLinkHostAudit(limit = 50): Promise<{ entries: LinkAuditEntryDto[] }> {
  return apiFetch(`/v1/link/host/audit?limit=${limit}`);
}

export async function regenerateLinkHostInvite(): Promise<{
  inviteToken: string;
  invite: { code: string; expiresAt: string };
}> {
  const body = await apiFetch<{
    inviteToken: string;
    invite: { code: string; expiresAt: string };
  }>("/v1/link/host/invite", { method: "POST" });
  return body;
}

export async function patchLinkHostChannels(input: {
  tailscale?: boolean;
  lan?: boolean;
  strictApproval?: boolean;
}): Promise<{ enabled: boolean; channels: { tailscale: boolean; lan: boolean }; strictApproval: boolean }> {
  return apiFetch("/v1/link/host/channels", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}
