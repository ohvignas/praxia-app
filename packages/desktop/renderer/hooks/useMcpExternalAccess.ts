import { useCallback, useEffect, useMemo, useState } from "react";
import {
  fetchMcpExternalAccess,
  generateMcpExternalToken as apiGenerateToken,
  patchMcpExternalSse,
  revokeMcpExternalToken as apiRevokeToken,
  type McpExternalAccessInfo,
} from "@/lib/api/mcp-external-access";
import { ApiError } from "@/lib/api/client";

export interface UseMcpExternalAccessResult {
  info: McpExternalAccessInfo | null;
  loaded: boolean;
  useDevApi: boolean;
  refresh: () => void;
  setExternalSse: (on: boolean) => Promise<{ ok: true } | { ok: false; reason: string }>;
  generateToken: () => Promise<
    | { ok: true; token: string; cursorConfig: string }
    | { ok: false; reason: string }
  >;
  revokeToken: () => Promise<{ ok: true }>;
  toggleInternalConnector: (on: boolean) => Promise<void>;
  canToggleInternal: boolean;
}

export function useMcpExternalAccess(): UseMcpExternalAccessResult {
  const bridge = typeof window !== "undefined" ? window.praxia?.mcp : undefined;
  const useDevApi = !bridge?.getExternalAccess;

  const [info, setInfo] = useState<McpExternalAccessInfo | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(() => {
    if (bridge?.getExternalAccess) {
      void bridge.getExternalAccess().then((data) => {
        setInfo({ ...data, anonymizeEgress: data.anonymizeEgress ?? true });
        setLoaded(true);
      });
      return;
    }
    void fetchMcpExternalAccess()
      .then((data) => {
        setInfo(data);
        setLoaded(true);
      })
      .catch(() => {
        setInfo(null);
        setLoaded(true);
      });
  }, [bridge]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const setExternalSse = useCallback(
    async (on: boolean) => {
      if (bridge?.setExternalSse) return bridge.setExternalSse({ sseEnabled: on });
      try {
        await patchMcpExternalSse(on);
        refresh();
        return { ok: true as const };
      } catch (err) {
        if (err instanceof ApiError && err.status === 400) {
          return { ok: false as const, reason: "token_required" };
        }
        return { ok: false as const, reason: "request_failed" };
      }
    },
    [bridge, refresh],
  );

  const generateToken = useCallback(async () => {
    if (bridge?.generateExternalToken) return bridge.generateExternalToken();
    try {
      const res = await apiGenerateToken();
      setInfo(res.info);
      return { ok: true as const, token: res.token, cursorConfig: res.cursorConfig };
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        return { ok: false as const, reason: "locked" };
      }
      return { ok: false as const, reason: "request_failed" };
    }
  }, [bridge]);

  const revokeToken = useCallback(async () => {
    if (bridge?.revokeExternalToken) {
      await bridge.revokeExternalToken();
      refresh();
      return { ok: true as const };
    }
    await apiRevokeToken();
    refresh();
    return { ok: true as const };
  }, [bridge, refresh]);

  const toggleInternalConnector = useCallback(
    async (on: boolean) => {
      if (!bridge?.getSettings || !bridge.setSettings) return;
      const current = await bridge.getSettings();
      const enabled = on
        ? [...new Set([...current.enabled, "cabinet-data"])]
        : current.enabled.filter((id) => id !== "cabinet-data");
      await bridge.setSettings({ enabled });
      refresh();
    },
    [bridge, refresh],
  );

  return useMemo(
    () => ({
      info,
      loaded,
      useDevApi,
      refresh,
      setExternalSse,
      generateToken,
      revokeToken,
      toggleInternalConnector,
      canToggleInternal: Boolean(bridge?.getSettings && bridge.setSettings),
    }),
    [
      info,
      loaded,
      useDevApi,
      refresh,
      setExternalSse,
      generateToken,
      revokeToken,
      toggleInternalConnector,
      bridge,
    ],
  );
}
