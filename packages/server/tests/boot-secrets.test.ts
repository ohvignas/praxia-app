import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

import {
  BOOT_SECRETS_REPLY,
  BOOT_SECRETS_REQUEST,
  BootSecretsError,
  applyBootSecrets,
  receiveBootSecrets,
  sanitizeBootSecrets,
} from "../src/boot-secrets";

function fakeProcess(connected = true) {
  const emitter = new EventEmitter();
  const send = vi.fn((_message: unknown) => true);
  return {
    proc: { send, connected, on: (e: "message", l: (m: unknown) => void) => emitter.on(e, l), off: (e: "message", l: (m: unknown) => void) => emitter.off(e, l) },
    send,
    emit: (message: unknown) => emitter.emit("message", message),
    listeners: () => emitter.listenerCount("message"),
  };
}

const KEY = "a".repeat(64);

describe("receiveBootSecrets", () => {
  it("asks the main process once and resolves with the secrets it sends", async () => {
    const p = fakeProcess();
    const pending = receiveBootSecrets(p.proc, { timeoutMs: 1000 });
    expect(p.send).toHaveBeenCalledWith({ type: BOOT_SECRETS_REQUEST });
    p.emit({ type: BOOT_SECRETS_REPLY, values: { PRAXIA_DB_KEY: KEY, PRAXIA_LICENSE_KEY: "lic" } });
    expect(await pending).toEqual({ PRAXIA_DB_KEY: KEY, PRAXIA_LICENSE_KEY: "lic" });
    expect(p.listeners()).toBe(0);
  });

  it("ignores malformed messages and other message types until the real reply arrives", async () => {
    const p = fakeProcess();
    const pending = receiveBootSecrets(p.proc, { timeoutMs: 1000 });
    p.emit(null);
    p.emit("texte");
    p.emit({ type: "praxia:legal-api-token", id: 1, token: "x" });
    p.emit({ type: BOOT_SECRETS_REPLY, values: "pas un objet" });
    p.emit({ type: BOOT_SECRETS_REPLY, values: { PRAXIA_DB_KEY: KEY } });
    expect(await pending).toEqual({ PRAXIA_DB_KEY: KEY });
  });

  it("no IPC channel: fails at once, with a message that carries no value", async () => {
    const noSend = { connected: true, on: vi.fn(), off: vi.fn() };
    await expect(receiveBootSecrets(noSend)).rejects.toMatchObject({ reason: "no_channel" });
    await expect(receiveBootSecrets(fakeProcess(false).proc)).rejects.toBeInstanceOf(BootSecretsError);
  });

  it("no answer: times out instead of starting without secrets", async () => {
    const p = fakeProcess();
    await expect(receiveBootSecrets(p.proc, { timeoutMs: 20 })).rejects.toMatchObject({ reason: "timeout" });
    expect(p.listeners()).toBe(0);
  });
});

describe("sanitizeBootSecrets", () => {
  it("keeps only names from the closed list, with sane string values", () => {
    expect(
      sanitizeBootSecrets({
        PRAXIA_DB_KEY: KEY,
        PRAXIA_BRIDGE_TOKEN: "",
        PRAXIA_IMPORT_GRANT_TOKEN: 42,
        PRAXIA_INTERNAL_TOKEN: "a\0b",
        PRAXIA_LICENSE_KEY: "x".repeat(9000),
        NODE_OPTIONS: "--require /tmp/evil.js",
        PATH: "/tmp",
        ELECTRON_RUN_AS_NODE: "0",
      }),
    ).toEqual({ PRAXIA_DB_KEY: KEY });
    expect(sanitizeBootSecrets(null)).toBeNull();
    expect(sanitizeBootSecrets([KEY])).toBeNull();
  });
});

describe("applyBootSecrets", () => {
  it("the channel wins: inherited values of these names are removed first, nothing else is touched", () => {
    const env: NodeJS.ProcessEnv = { PRAXIA_DB_KEY: "héritée", PRAXIA_LICENSE_KEY: "héritée", PORT: "3001" };
    applyBootSecrets(env, { PRAXIA_DB_KEY: KEY });
    expect(env).toEqual({ PRAXIA_DB_KEY: KEY, PORT: "3001" });
  });
});
