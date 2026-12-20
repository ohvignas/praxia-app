import type { IpcMainInvokeEvent } from "electron";
import { describe, expect, it } from "vitest";

import {
  assertTrustedIpcSender,
  createSecureIpc,
  isTrustedRendererUrl,
  trustedPackagedRendererUrl,
} from "../electron/ipc-guard";
import type { IpcMain } from "electron";

function eventFromUrl(url: string): IpcMainInvokeEvent {
  return { senderFrame: { url } } as IpcMainInvokeEvent;
}

// Fausse implémentation d'ipcMain : capte les enregistrements puis permet de
// déclencher le callback enregistré avec un event arbitraire (fiable / non fiable).
function fakeIpcMain() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const listeners = new Map<string, (event: unknown, ...args: unknown[]) => void>();
  return {
    ipcMain: {
      handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) => handlers.set(channel, fn),
      on: (channel: string, fn: (event: unknown, ...args: unknown[]) => void) => listeners.set(channel, fn),
    } as unknown as IpcMain,
    invoke: (channel: string, event: unknown, ...args: unknown[]) => handlers.get(channel)?.(event, ...args),
    emit: (channel: string, event: unknown, ...args: unknown[]) => listeners.get(channel)?.(event, ...args),
  };
}

const TRUSTED_URL = trustedPackagedRendererUrl();
const trustedEvent = { senderFrame: { url: TRUSTED_URL } } as IpcMainInvokeEvent;
const untrustedEvent = { senderFrame: { url: "https://evil.example/" } } as IpcMainInvokeEvent;

describe("isTrustedRendererUrl", () => {
  it("allows packaged app:// renderer", () => {
    const trustedUrl = trustedPackagedRendererUrl();

    expect(isTrustedRendererUrl(trustedUrl, false, trustedUrl)).toBe(true);
    expect(isTrustedRendererUrl("app://praxia/index.html", false, trustedUrl)).toBe(true);
  });

  it("allows vite dev renderer only in dev mode", () => {
    expect(isTrustedRendererUrl("http://localhost:5173/src/main.jsx", true)).toBe(true);
    expect(isTrustedRendererUrl("http://127.0.0.1:5173/src/main.jsx", true)).toBe(true);
    expect(isTrustedRendererUrl("http://localhost:5173/src/main.jsx", false)).toBe(false);
    expect(isTrustedRendererUrl("http://evil.test:5173/src/main.jsx", true)).toBe(false);
  });

  it("rejects remote web origins", () => {
    expect(isTrustedRendererUrl("https://example.com", false)).toBe(false);
    expect(isTrustedRendererUrl("https://example.com", true)).toBe(false);
  });

  it("rejects file renderer in every mode (C-32: app:// only)", () => {
    expect(isTrustedRendererUrl("file:///tmp/praxia/dist/index.html", true)).toBe(false);
    expect(isTrustedRendererUrl("file:///tmp/praxia/dist/index.html", false, trustedPackagedRendererUrl())).toBe(
      false,
    );
  });

  it("rejects arbitrary local files and foreign app hosts in packaged mode", () => {
    const trustedUrl = trustedPackagedRendererUrl();

    expect(isTrustedRendererUrl("file:///tmp/evil.html", false, trustedUrl)).toBe(false);
    expect(
      isTrustedRendererUrl("file:///tmp/Praxia.app/Contents/Resources/app.asar/dist/index.html", false, trustedUrl),
    ).toBe(false);
    expect(isTrustedRendererUrl("app://evil/index.html", false, trustedUrl)).toBe(false);
    expect(isTrustedRendererUrl("app://praxia/index.html", true, trustedUrl)).toBe(false);
  });

  it("allows packaged renderer on HashRouter routes (hash/query ignored)", () => {
    // The renderer uses HashRouter, so the sender frame URL carries a #/route
    // fragment once the user navigates. The trust check must compare the
    // document URL only — otherwise IPC (bridge token, unlock, native pickers)
    // breaks on every non-root route.
    const trustedUrl = trustedPackagedRendererUrl();

    expect(isTrustedRendererUrl(`${trustedUrl}#/library`, false, trustedUrl)).toBe(true);
    expect(isTrustedRendererUrl(`${trustedUrl}#/dossiers/seed-case-0190`, false, trustedUrl)).toBe(true);
    expect(isTrustedRendererUrl(`${trustedUrl}?x=1#/reglages`, false, trustedUrl)).toBe(true);
  });

  it("still rejects a different origin even with a matching hash route", () => {
    const trustedUrl = trustedPackagedRendererUrl();

    expect(isTrustedRendererUrl("file:///tmp/evil.html#/library", false, trustedUrl)).toBe(false);
    expect(isTrustedRendererUrl("app://evil/index.html#/library", false, trustedUrl)).toBe(false);
  });
});

describe("assertTrustedIpcSender", () => {
  it("accepts trusted sender frame urls", () => {
    expect(() => assertTrustedIpcSender(eventFromUrl("http://localhost:5173/src/main.jsx"), true)).not.toThrow();
  });

  it("rejects untrusted sender frame urls", () => {
    expect(() => assertTrustedIpcSender(eventFromUrl("https://example.com"), false)).toThrow(
      "Untrusted Praxia renderer origin: https://example.com",
    );
  });

  it("rejette une senderFrame null (frame détachée)", () => {
    // Electron ≥30 : senderFrame peut être null sur une frame détachée / en cours
    // de navigation. On doit échouer proprement (fail-closed), pas crasher.
    const trustedUrl = trustedPackagedRendererUrl();
    const event = { senderFrame: null } as unknown as IpcMainInvokeEvent;
    expect(() => assertTrustedIpcSender(event, false, trustedUrl)).toThrow(/sender frame/i);
  });

  it("rejette une origine non fiable", () => {
    const trustedUrl = trustedPackagedRendererUrl();
    expect(() => assertTrustedIpcSender(eventFromUrl("https://evil.example/"), false, trustedUrl)).toThrow(/Untrusted/);
  });

  it("accepte l'URL renderer packagée (hash route ignorée)", () => {
    const trustedUrl = trustedPackagedRendererUrl();
    expect(() => assertTrustedIpcSender(eventFromUrl(`${trustedUrl}#/dossiers`), false, trustedUrl)).not.toThrow();
  });
});

// Wrapper d'enregistrement IPC : un SEUL point gardé. Tout handler passé par
// createSecureIpc valide l'origine de l'émetteur AVANT d'exécuter le métier —
// impossible d'enregistrer un handler non gardé (défense en profondeur vs un
// futur `ipcMain.handle` direct qui oublierait la ligne de garde).
describe("createSecureIpc", () => {
  it("handle: exécute le handler métier pour une origine fiable et transmet event + args + valeur de retour", () => {
    const fake = fakeIpcMain();
    const secure = createSecureIpc(fake.ipcMain, false, TRUSTED_URL);
    const received: Array<[unknown, unknown]> = [];
    secure.handle("praxia:demo", (_event, a, b) => {
      received.push([a, b]);
      return "ok";
    });

    const result = fake.invoke("praxia:demo", trustedEvent, 1, 2);

    expect(result).toBe("ok");
    expect(received).toEqual([[1, 2]]);
  });

  it("handle: BLOQUE (throw) une origine non fiable et n'appelle JAMAIS le handler métier", () => {
    const fake = fakeIpcMain();
    const secure = createSecureIpc(fake.ipcMain, false, TRUSTED_URL);
    let called = false;
    secure.handle("praxia:demo", () => {
      called = true;
    });

    expect(() => fake.invoke("praxia:demo", untrustedEvent)).toThrow(/Untrusted/);
    expect(called).toBe(false);
  });

  it("handle: fail-closed quand senderFrame est null (frame détachée)", () => {
    const fake = fakeIpcMain();
    const secure = createSecureIpc(fake.ipcMain, false, TRUSTED_URL);
    let called = false;
    secure.handle("praxia:demo", () => {
      called = true;
    });
    const nullFrame = { senderFrame: null } as unknown as IpcMainInvokeEvent;

    expect(() => fake.invoke("praxia:demo", nullFrame)).toThrow(/sender frame/i);
    expect(called).toBe(false);
  });

  it("on: garde aussi les canaux fire-and-forget (accepte fiable, bloque non fiable)", () => {
    const fake = fakeIpcMain();
    const secure = createSecureIpc(fake.ipcMain, false, TRUSTED_URL);

    let trustedCalls = 0;
    secure.on("praxia:activity", () => {
      trustedCalls++;
    });
    fake.emit("praxia:activity", trustedEvent);
    expect(trustedCalls).toBe(1);

    let blockedCalls = 0;
    secure.on("praxia:activity2", () => {
      blockedCalls++;
    });
    expect(() => fake.emit("praxia:activity2", untrustedEvent)).toThrow(/Untrusted/);
    expect(blockedCalls).toBe(0);
  });

  it("dev: accepte l'origine vite http://localhost:5173", () => {
    const fake = fakeIpcMain();
    const secure = createSecureIpc(fake.ipcMain, true, undefined);
    let called = false;
    secure.handle("praxia:demo", () => {
      called = true;
    });

    fake.invoke("praxia:demo", { senderFrame: { url: "http://localhost:5173/" } } as IpcMainInvokeEvent);
    expect(called).toBe(true);
  });
});
