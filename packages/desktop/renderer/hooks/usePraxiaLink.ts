import { useCallback, useEffect, useMemo, useState } from "react";
import type { PraxiaLinkInfo } from "@/praxia-bridge.d";
import {
  approveLinkHostDevice,
  fetchLinkHostAudit,
  fetchLinkHostDevices,
  revokeLinkHostDevice,
  type LinkAuditEntryDto,
  type LinkPairedDeviceDto,
} from "@/lib/api/praxia-link-host";

export interface UsePraxiaLinkResult {
  info: PraxiaLinkInfo | null;
  loaded: boolean;
  devices: LinkPairedDeviceDto[];
  audit: LinkAuditEntryDto[];
  refresh: () => void;
  refreshHostAdmin: () => Promise<void>;
  hostEnable: (input: {
    deviceName?: string;
    bindAddress?: string;
    port?: number;
    channels?: { tailscale?: boolean; lan?: boolean };
    strictApproval?: boolean;
  }) => Promise<
    | { ok: true; inviteToken: string; inviteCode: string; info: PraxiaLinkInfo; warning?: string }
    | { ok: false; reason: string }
  >;
  hostDisable: () => Promise<{ ok: true; info: PraxiaLinkInfo }>;
  pair: (
    input:
      | { hostUrl: string; inviteCode: string }
      | {
          hostName: string;
          hostUrls: { tailscale?: string; lan?: string };
          deviceToken: string;
          certPin: string;
          preferredChannel?: "auto" | "tailscale" | "lan";
        },
  ) => Promise<{ ok: true; info: PraxiaLinkInfo } | { ok: false; reason: string }>;
  disconnect: () => Promise<{ ok: true; info: PraxiaLinkInfo }>;
  testConnection: () => Promise<{ ok: true } | { ok: false; reason: string }>;
  revokeDevice: (deviceRowId: string) => Promise<void>;
  approveDevice: (deviceRowId: string) => Promise<void>;
  regenerateInvite: () => Promise<{ inviteToken: string; inviteCode: string; expiresAt: string }>;
  setChannels: (input: {
    tailscale?: boolean;
    lan?: boolean;
    strictApproval?: boolean;
  }) => Promise<void>;
}

export function usePraxiaLink(): UsePraxiaLinkResult {
  const bridge = typeof window !== "undefined" ? window.praxia?.link : undefined;

  const [info, setInfo] = useState<PraxiaLinkInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [devices, setDevices] = useState<LinkPairedDeviceDto[]>([]);
  const [audit, setAudit] = useState<LinkAuditEntryDto[]>([]);

  const refreshHostAdmin = useCallback(async () => {
    if (info?.role !== "host" || !info.enabled) {
      setDevices([]);
      setAudit([]);
      return;
    }
    try {
      const [devicesRes, auditRes] = await Promise.all([
        fetchLinkHostDevices(),
        fetchLinkHostAudit(),
      ]);
      setDevices(devicesRes.devices);
      setAudit(auditRes.entries);
    } catch {
      setDevices([]);
      setAudit([]);
    }
  }, [info?.role, info?.enabled]);

  const refresh = useCallback(() => {
    if (bridge?.getInfo) {
      void bridge.getInfo().then((data) => {
        setInfo(data);
        setLoaded(true);
      });
      return;
    }
    setInfo(null);
    setLoaded(true);
  }, [bridge]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (info?.role === "host" && info.enabled) {
      void refreshHostAdmin();
    }
  }, [info?.role, info?.enabled, refreshHostAdmin]);

  const hostEnable = useCallback(
    async (input: {
      deviceName?: string;
      bindAddress?: string;
      port?: number;
      channels?: { tailscale?: boolean; lan?: boolean };
      strictApproval?: boolean;
    }) => {
      if (!bridge?.hostEnable) return { ok: false as const, reason: "unavailable" };
      const result = await bridge.hostEnable(input);
      if (result.ok) setInfo(result.info);
      return result;
    },
    [bridge],
  );

  const hostDisable = useCallback(async () => {
    if (!bridge?.hostDisable) throw new Error("unavailable");
    const result = await bridge.hostDisable();
    setInfo(result.info);
    setDevices([]);
    setAudit([]);
    return result;
  }, [bridge]);

  const pair = useCallback(
    async (
      input:
        | { hostUrl: string; inviteCode: string }
        | {
            hostName: string;
            hostUrls: { tailscale?: string; lan?: string };
            deviceToken: string;
            certPin: string;
            preferredChannel?: "auto" | "tailscale" | "lan";
          },
    ) => {
      if (!bridge?.pair) return { ok: false as const, reason: "unavailable" };
      const result = await bridge.pair(input);
      if (result.ok) setInfo(result.info);
      return result;
    },
    [bridge],
  );

  const disconnect = useCallback(async () => {
    if (!bridge?.disconnect) throw new Error("unavailable");
    const result = await bridge.disconnect();
    setInfo(result.info);
    return result;
  }, [bridge]);

  const testConnection = useCallback(async () => {
    if (!bridge?.testConnection) return { ok: false as const, reason: "unavailable" };
    return bridge.testConnection();
  }, [bridge]);

  const revokeDevice = useCallback(
    async (deviceRowId: string) => {
      await revokeLinkHostDevice(deviceRowId);
      await refreshHostAdmin();
    },
    [refreshHostAdmin],
  );

  const approveDevice = useCallback(
    async (deviceRowId: string) => {
      await approveLinkHostDevice(deviceRowId);
      await refreshHostAdmin();
    },
    [refreshHostAdmin],
  );

  const regenerateInvite = useCallback(async () => {
    if (!bridge?.hostRegenerateInvite) throw new Error("unavailable");
    const result = await bridge.hostRegenerateInvite();
    if (!result.ok) throw new Error(result.reason);
    setInfo(result.info);
    return {
      inviteToken: result.inviteToken,
      inviteCode: result.inviteCode,
      expiresAt: result.info.inviteExpiresAt ?? "",
    };
  }, [bridge]);

  const setChannels = useCallback(
    async (input: { tailscale?: boolean; lan?: boolean; strictApproval?: boolean }) => {
      if (!bridge?.hostPatchChannels) throw new Error("unavailable");
      const result = await bridge.hostPatchChannels(input);
      if (!result.ok) throw new Error(result.reason);
      setInfo(result.info);
    },
    [bridge],
  );

  return useMemo(
    () => ({
      info,
      loaded,
      devices,
      audit,
      refresh,
      refreshHostAdmin,
      hostEnable,
      hostDisable,
      pair,
      disconnect,
      testConnection,
      revokeDevice,
      approveDevice,
      regenerateInvite,
      setChannels,
    }),
    [
      info,
      loaded,
      devices,
      audit,
      refresh,
      refreshHostAdmin,
      hostEnable,
      hostDisable,
      pair,
      disconnect,
      testConnection,
      revokeDevice,
      approveDevice,
      regenerateInvite,
      setChannels,
    ],
  );
}
