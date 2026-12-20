import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent } from "electron";

import { APP_INDEX_URL } from "./app-protocol";

export function trustedPackagedRendererUrl(): string {
  return APP_INDEX_URL;
}

/** href without `#hash` or `?query` — the SPA's HashRouter route must not affect trust. */
function urlWithoutFragment(parsed: URL): string {
  parsed.hash = "";
  parsed.search = "";
  return parsed.href;
}

export function isTrustedRendererUrl(url: string, isDev: boolean, packagedRendererUrl?: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "app:") {
      if (isDev) return false;
      // HashRouter appends `#/route` to the sender frame URL once the user
      // navigates; compare the document URL only so IPC keeps working off-root.
      return Boolean(packagedRendererUrl) && urlWithoutFragment(parsed) === packagedRendererUrl;
    }
    if (parsed.protocol === "file:") {
      // C-32: packaged renderer is `app://`, never `file://`.
      return false;
    }
    if (!isDev) return false;
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
      parsed.port === "5173"
    );
  } catch {
    return false;
  }
}

export function assertTrustedIpcSender(
  event: IpcMainInvokeEvent | IpcMainEvent,
  isDev: boolean,
  packagedRendererUrl?: string,
): void {
  const frame = event.senderFrame;
  if (!frame) {
    // Electron ≥30 : la frame émettrice peut être null (frame détachée / en
    // cours de navigation). Fail-closed : on refuse l'IPC.
    throw new Error("Untrusted Praxia renderer origin: sender frame unavailable");
  }
  if (!isTrustedRendererUrl(frame.url, isDev, packagedRendererUrl)) {
    throw new Error(`Untrusted Praxia renderer origin: ${frame.url}`);
  }
}

// ── Enregistrement IPC gardé (point d'entrée unique) ────────────────────────
// Tous les handlers IPC privilégiés doivent valider l'origine de l'émetteur.
// Plutôt que de répéter `assertTrustedIpcSender(...)` en 1re ligne de chaque
// handler (55 fois → un futur handler peut oublier la ligne = trou silencieux),
// on enregistre via ce wrapper : le guard est injecté AVANT le métier, de façon
// non-oubliable. C'est de la défense en profondeur — la garde existante reste
// correcte, mais elle devient structurellement impossible à omettre.

export interface SecureIpc {
  /** Comme `ipcMain.handle`, mais valide l'origine de l'émetteur avant d'appeler `handler`. */
  handle(
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: never[]) => unknown,
  ): void;
  /** Comme `ipcMain.on`, mais valide l'origine de l'émetteur avant d'appeler `handler`. */
  on(channel: string, handler: (event: IpcMainEvent, ...args: never[]) => void): void;
}

/**
 * Fabrique un enregistreur IPC qui garde l'origine de chaque message. `ipcMain`,
 * `isDev` et `packagedRendererUrl` sont capturés une fois ; chaque `handle`/`on`
 * enveloppe le handler métier derrière `assertTrustedIpcSender` (fail-closed).
 */
export function createSecureIpc(ipcMain: IpcMain, isDev: boolean, packagedRendererUrl?: string): SecureIpc {
  return {
    handle(channel, handler) {
      ipcMain.handle(channel, (event, ...args) => {
        assertTrustedIpcSender(event, isDev, packagedRendererUrl);
        return (handler as (event: IpcMainInvokeEvent, ...a: unknown[]) => unknown)(event, ...args);
      });
    },
    on(channel, handler) {
      ipcMain.on(channel, (event, ...args) => {
        assertTrustedIpcSender(event, isDev, packagedRendererUrl);
        (handler as (event: IpcMainEvent, ...a: unknown[]) => void)(event, ...args);
      });
    },
  };
}
