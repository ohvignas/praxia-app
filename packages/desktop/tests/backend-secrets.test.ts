import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

import {
  BOOT_SECRETS_REPLY,
  BOOT_SECRETS_REQUEST,
  BOOT_SECRET_NAMES,
  attachBackendSecretsBridge,
  backendSecretsEnv,
} from "../electron/backend-secrets";
import * as serverSide from "../../server/src/boot-secrets";

function fakeChild(connected = true) {
  const emitter = new EventEmitter();
  const send = vi.fn((_m: unknown) => true);
  return { child: { on: (e: "message", l: (m: unknown) => void) => emitter.on(e, l), send, connected }, send, emit: (m: unknown) => emitter.emit("message", m) };
}

describe("attachBackendSecretsBridge", () => {
  it("answers the backend request with the closed list of secrets, skipping empty ones", () => {
    const c = fakeChild();
    attachBackendSecretsBridge(c.child, () => ({ PRAXIA_DB_KEY: "k", PRAXIA_LICENSE_KEY: null, PRAXIA_BRIDGE_TOKEN: "b", PRAXIA_IMPORT_GRANT_TOKEN: "", PRAXIA_INTERNAL_TOKEN: undefined }));
    c.emit({ type: BOOT_SECRETS_REQUEST });
    expect(c.send).toHaveBeenCalledWith({ type: BOOT_SECRETS_REPLY, values: { PRAXIA_DB_KEY: "k", PRAXIA_BRIDGE_TOKEN: "b" } });
  });

  it("delivers once per launched backend: a second request gets nothing", () => {
    const c = fakeChild();
    const provide = vi.fn(() => ({ PRAXIA_DB_KEY: "k" }));
    attachBackendSecretsBridge(c.child, provide);
    c.emit({ type: BOOT_SECRETS_REQUEST });
    c.emit({ type: BOOT_SECRETS_REQUEST });
    expect(c.send).toHaveBeenCalledTimes(1);
    expect(provide).toHaveBeenCalledTimes(1);
  });

  it("never sends anything unasked, nor on another message type", () => {
    const c = fakeChild();
    const provide = vi.fn(() => ({ PRAXIA_DB_KEY: "k" }));
    attachBackendSecretsBridge(c.child, provide);
    c.emit(null);
    c.emit("praxia:boot-secrets:request");
    c.emit({ type: "praxia:legal-api-token:request", id: 1 });
    expect(c.send).not.toHaveBeenCalled();
    expect(provide).not.toHaveBeenCalled();
  });

  it("closed channel: nothing is read from the keychain, nothing is sent", () => {
    const c = fakeChild(false);
    const provide = vi.fn(() => ({ PRAXIA_DB_KEY: "k" }));
    attachBackendSecretsBridge(c.child, provide);
    c.emit({ type: BOOT_SECRETS_REQUEST });
    expect(provide).not.toHaveBeenCalled();
  });
});

describe("backendSecretsEnv", () => {
  it("carries no secret: only the source marker, and strips inherited values of these names", () => {
    const env = backendSecretsEnv();
    expect(env.PRAXIA_SECRETS_SOURCE).toBe("ipc");
    for (const name of BOOT_SECRET_NAMES) {
      expect(name in env).toBe(true);
      expect(env[name]).toBeUndefined();
    }
  });
});

describe("contract with the backend", () => {
  it("both sides use the same message types and the same closed list of names", () => {
    expect(BOOT_SECRETS_REQUEST).toBe(serverSide.BOOT_SECRETS_REQUEST);
    expect(BOOT_SECRETS_REPLY).toBe(serverSide.BOOT_SECRETS_REPLY);
    expect([...BOOT_SECRET_NAMES]).toEqual([...serverSide.BOOT_SECRET_NAMES]);
  });
});
