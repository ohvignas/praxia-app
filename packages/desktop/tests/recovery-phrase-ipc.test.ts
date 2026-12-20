import { describe, expect, it, vi } from "vitest";

import { createRecoveryClipboard, registerRecoveryPhraseIpc } from "../electron/recovery-phrase-ipc";

const PHRASE = "abandon ability able about above absent absorb abstract absurd abuse access accident";

function fakeClipboard(initial = "") {
  let text = initial;
  return {
    writeText: vi.fn((t: string) => {
      text = t;
    }),
    readText: vi.fn(() => text),
    clear: vi.fn(() => {
      text = "";
    }),
    current: () => text,
    set: (t: string) => {
      text = t;
    },
  };
}

describe("presse-papiers de la phrase (processus principal)", () => {
  it("copie la phrase lue par le principal, puis l'efface à 60 s si elle y est encore", async () => {
    vi.useFakeTimers();
    const clipboard = fakeClipboard();
    const rc = createRecoveryClipboard({ clipboard, readPhrase: () => Promise.resolve(PHRASE) });
    expect(await rc.copy()).toEqual({ copied: true });
    expect(clipboard.current()).toBe(PHRASE);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(clipboard.clear).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(clipboard.clear).toHaveBeenCalledTimes(1);
    expect(clipboard.current()).toBe("");
    vi.useRealTimers();
  });

  it("l'avocat a copié autre chose entre-temps : rien n'est effacé", async () => {
    vi.useFakeTimers();
    const clipboard = fakeClipboard();
    const rc = createRecoveryClipboard({ clipboard, readPhrase: () => Promise.resolve(PHRASE) });
    await rc.copy();
    clipboard.set("note personnelle");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(clipboard.clear).not.toHaveBeenCalled();
    expect(clipboard.current()).toBe("note personnelle");
    vi.useRealTimers();
  });

  it("à la fermeture de l'app : effacée tout de suite si elle y est encore, et le minuteur est annulé", async () => {
    vi.useFakeTimers();
    const clipboard = fakeClipboard();
    const rc = createRecoveryClipboard({ clipboard, readPhrase: () => Promise.resolve(PHRASE) });
    await rc.copy();
    rc.clearIfStillCopied();
    expect(clipboard.clear).toHaveBeenCalledTimes(1);
    clipboard.set("autre");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(clipboard.current()).toBe("autre");
    vi.useRealTimers();
  });

  it("aucune phrase en attente : rien n'est copié", async () => {
    const clipboard = fakeClipboard("avant");
    const rc = createRecoveryClipboard({ clipboard, readPhrase: () => Promise.resolve(null) });
    expect(await rc.copy()).toEqual({ copied: false });
    expect(clipboard.writeText).not.toHaveBeenCalled();
    rc.clearIfStillCopied();
    expect(clipboard.current()).toBe("avant");
  });
});

describe("câblage IPC de la phrase (processus principal)", () => {
  function setup() {
    const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
    const ipc = { handle: (channel: string, h: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, h) };
    const deps = {
      readPending: vi.fn(() => Promise.resolve(PHRASE as string | null)),
      status: vi.fn(() => Promise.resolve("pending" as const)),
      confirm: vi.fn(() => Promise.resolve()),
      acknowledgeUnavailable: vi.fn(() => Promise.resolve()),
      clipboard: { copy: vi.fn(() => Promise.resolve({ copied: true })), clearIfStillCopied: vi.fn() },
    };
    registerRecoveryPhraseIpc(ipc as never, deps);
    return { handlers, deps };
  }

  it("chaque canal appelle la bonne opération", async () => {
    const { handlers, deps } = setup();
    expect(await handlers.get("praxia:get-setup-mnemonic")?.({})).toBe(PHRASE);
    expect(await handlers.get("praxia:get-setup-mnemonic-status")?.({})).toBe("pending");
    await handlers.get("praxia:ack-setup-mnemonic")?.({});
    expect(deps.confirm).toHaveBeenCalledTimes(1);
    await handlers.get("praxia:ack-recovery-unavailable")?.({});
    expect(deps.acknowledgeUnavailable).toHaveBeenCalledTimes(1);
    expect(deps.confirm).toHaveBeenCalledTimes(1);
    expect(await handlers.get("praxia:copy-setup-mnemonic")?.({})).toEqual({ copied: true });
  });

  it("copie : le texte éventuellement envoyé par le renderer est ignoré (le principal lit la phrase lui-même)", async () => {
    const { handlers, deps } = setup();
    await handlers.get("praxia:copy-setup-mnemonic")?.({}, "texte forgé par la page");
    expect(deps.clipboard.copy).toHaveBeenCalledWith();
  });
});

describe("câblage IPC de la phrase (preload)", () => {
  it("les méthodes du pont invoquent les canaux sans transmettre la phrase", async () => {
    const invoke = vi.fn(() => Promise.resolve());
    let exposed: Record<string, (...args: unknown[]) => unknown> = {};
    vi.resetModules();
    vi.doMock("electron", () => ({
      contextBridge: { exposeInMainWorld: (_name: string, api: typeof exposed) => (exposed = api) },
      ipcRenderer: { invoke, on: vi.fn(), removeListener: vi.fn(), send: vi.fn() },
    }));
    await import("../electron/preload");
    await exposed.copySetupMnemonic!();
    expect(invoke).toHaveBeenLastCalledWith("praxia:copy-setup-mnemonic");
    await exposed.acknowledgeRecoveryUnavailable!();
    expect(invoke).toHaveBeenLastCalledWith("praxia:ack-recovery-unavailable");
    await exposed.ackSetupMnemonic!();
    expect(invoke).toHaveBeenLastCalledWith("praxia:ack-setup-mnemonic");
    await exposed.getSetupMnemonicStatus!();
    expect(invoke).toHaveBeenLastCalledWith("praxia:get-setup-mnemonic-status");
    vi.doUnmock("electron");
  });
});
