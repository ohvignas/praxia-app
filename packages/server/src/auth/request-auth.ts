import { AsyncLocalStorage } from "node:async_hooks";

import { isLocalhostRequest } from "../api/v1/praxia/mcp-cabinet/external-access.js";
import type { PraxiaAuth } from "../api/v1/praxia/context.js";
import type { LinkStore } from "../persistence/link-store.js";
import { createDesktopTokenAuth } from "./desktop-token.js";
import { createDbLinkDeviceAuthSource, createLinkDeviceAuth } from "./link-device-auth.js";

export interface RequestAuthContext {
  remoteAddress?: string;
  linkProxied?: boolean;
}

export const requestAuthStore = new AsyncLocalStorage<RequestAuthContext>();

export function runWithRequestAuth<T>(ctx: RequestAuthContext, fn: () => T): T {
  return requestAuthStore.run(ctx, fn);
}

function getRequestAuth(): RequestAuthContext | undefined {
  return requestAuthStore.getStore();
}

function createScopedDesktopAuth(bridgeToken: string | undefined): PraxiaAuth | null {
  const inner = createDesktopTokenAuth(bridgeToken);
  if (!inner) return null;

  return {
    verifyBearer: async (candidate) => {
      const ctx = getRequestAuth();
      if (ctx?.linkProxied) return null;
      if (!isLocalhostRequest(ctx?.remoteAddress)) return null;
      return inner.verifyBearer(candidate);
    },
  };
}

function createCompositeAuth(auths: Array<PraxiaAuth | null>): PraxiaAuth {
  const active = auths.filter((a): a is PraxiaAuth => a !== null);
  if (active.length === 0) {
    return { verifyBearer: () => Promise.resolve(null) };
  }

  return {
    verifyBearer: async (candidate) => {
      for (const auth of active) {
        const identity = await auth.verifyBearer(candidate);
        if (identity !== null) return identity;
      }
      return null;
    },
  };
}

export interface ProductionPraxiaAuthOptions {
  linkStore?: LinkStore | null;
}

export function createProductionPraxiaAuth(
  env: NodeJS.ProcessEnv,
  options?: ProductionPraxiaAuthOptions,
): PraxiaAuth {
  const bridgeToken = env.PRAXIA_BRIDGE_TOKEN?.trim();
  const dbLinkSource =
    options?.linkStore != null ? createDbLinkDeviceAuthSource(options.linkStore) : undefined;
  return createCompositeAuth([
    createScopedDesktopAuth(bridgeToken),
    createLinkDeviceAuth(env, dbLinkSource),
  ]);
}
