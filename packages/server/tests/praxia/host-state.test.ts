import { describe, expect, it, beforeEach, afterEach } from "vitest";

import {
  clearInMemoryHostState,
  generateHostInvite,
  readHostState,
  setInMemoryHostState,
  verifyInviteCode,
  writeHostState,
} from "../../src/api/v1/praxia/link/host-state.js";

describe("host-state", () => {
  beforeEach(() => {
    setInMemoryHostState(null);
  });

  afterEach(() => {
    clearInMemoryHostState();
  });

  it("verifyInviteCode uses timing-safe comparison", () => {
    const invite = generateHostInvite();
    setInMemoryHostState({
      enabled: true,
      deviceName: "Host",
      channels: { tailscale: false, lan: true },
      strictApproval: false,
      invite: {
        code: invite.inviteCode,
        expiresAt: invite.expiresAt,
        tokenHash: invite.tokenHash,
      },
    });

    expect(verifyInviteCode(invite.inviteCode)).toBe(true);
    expect(verifyInviteCode("00000000")).toBe(false);
    expect(verifyInviteCode(`${invite.inviteCode.slice(0, 7)}X`)).toBe(false);
  });

  it("round-trips lanUrl in host state", () => {
    const invite = generateHostInvite();
    const state = {
      enabled: true,
      deviceName: "Host",
      channels: { tailscale: false, lan: true },
      strictApproval: false,
      invite: {
        code: invite.inviteCode,
        expiresAt: invite.expiresAt,
        tokenHash: invite.tokenHash,
      },
      lanUrl: "https://192.168.1.50:8443",
    };

    writeHostState(state);
    const loaded = readHostState();
    expect(loaded.lanUrl).toBe("https://192.168.1.50:8443");
  });
});
