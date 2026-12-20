import { describe, expect, it, vi } from "vitest";

import {
  attachToElectronSession,
  decideElectronRequest,
} from "../src/electron-wrapper.js";
import type { FirewallConfig } from "../src/types.js";
import { DEFAULT_WHITELIST } from "../src/whitelist.js";

const config: FirewallConfig = {
  whitelist: DEFAULT_WHITELIST,
  scanPii: true,
};

describe("decideElectronRequest", () => {
  it("allows whitelisted URL with no body", () => {
    const r = decideElectronRequest({ url: "https://api.bubble.io/v1/ping" }, config);
    expect(r.decision).toBe("allow");
  });

  it("blocks non-whitelisted URL", () => {
    const r = decideElectronRequest({ url: "https://evil.com/" }, config);
    expect(r.decision).toBe("block_domain_not_whitelisted");
  });

  it("decodes uploadData bytes and detects PII in body", () => {
    const body = "Dossier Martin, SIRET 73282932000074";
    const bytes = new TextEncoder().encode(body);
    const r = decideElectronRequest(
      { url: "https://api.bubble.io/v1/sync", method: "POST", uploadData: [{ bytes }] },
      config,
    );
    expect(r.decision).toBe("block_pii_in_body");
  });
});

describe("attachToElectronSession", () => {
  it("calls webRequest.onBeforeRequest with a listener that respects policy", () => {
    let capturedListener:
      | ((details: object, cb: (response: object) => void) => void)
      | undefined;
    const mockSession = {
      webRequest: {
        onBeforeRequest: vi.fn(
          (_filter, listener: (details: object, cb: (response: object) => void) => void) => {
            capturedListener = listener;
          },
        ),
      },
    };

    attachToElectronSession(mockSession, config);
    expect(mockSession.webRequest.onBeforeRequest).toHaveBeenCalledOnce();
    expect(capturedListener).toBeDefined();

    // Test allow path
    const allowCb = vi.fn();
    capturedListener!({ url: "https://api.bubble.io/v1/ping" }, allowCb);
    expect(allowCb).toHaveBeenCalledWith({ cancel: false });

    // Test block path
    const blockCb = vi.fn();
    capturedListener!({ url: "https://evil.com/" }, blockCb);
    expect(blockCb).toHaveBeenCalledWith({ cancel: true });
  });

  it("calls auditSink.onBlocked on a blocked Electron request", () => {
    const onBlocked = vi.fn();
    const mockSession = {
      webRequest: {
        onBeforeRequest: vi.fn(
          (_filter, listener: (details: object, cb: (response: object) => void) => void) => {
            listener({ url: "https://evil.com/" }, vi.fn());
          },
        ),
      },
    };

    attachToElectronSession(mockSession, {
      ...config,
      auditSink: { onBlocked },
    });
    expect(onBlocked).toHaveBeenCalledOnce();
  });
});
