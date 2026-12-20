// Electron wrapper — stub. Implémentation réelle reportée à Plan 31
// (Build Electron Workstation) où l'API `session.webRequest.onBeforeRequest`
// devient disponible et où le renderer process apparaît.
//
// Le node-wrapper (install/uninstall) couvre déjà 100 % du process main et
// des renderer en mode Node integration. Le manque structurel : un renderer
// process configuré en `sandbox: true, nodeIntegration: false` ne déclenchera
// pas notre patch fetch (le fetch là est le natif Chromium, pas Node).
//
// Pour ce cas-là, on devra brancher `session.webRequest.onBeforeRequest` au
// niveau du main process, avec la même policy. C'est le job de Plan 31.

import { decide } from "./policy.js";
import type { FirewallConfig, OutboundRequest, PolicyResult } from "./types.js";

/**
 * Évalue une requête Electron-style (`details` venant de webRequest.onBeforeRequest).
 *
 * Implémenté en `pure function` pour qu'il puisse être appelé depuis le main
 * process Electron sans dépendre du wrapper Node.
 */
export function decideElectronRequest(
  details: { url: string; method?: string; uploadData?: { bytes?: Uint8Array }[] },
  config: FirewallConfig,
): PolicyResult {
  const body = details.uploadData?.[0]?.bytes
    ? Buffer.from(details.uploadData[0].bytes).toString("utf-8")
    : undefined;
  const req: OutboundRequest =
    body !== undefined
      ? { url: details.url, method: details.method ?? "GET", body, source: "electron-webrequest" }
      : { url: details.url, method: details.method ?? "GET", source: "electron-webrequest" };
  return decide(req, config);
}

/**
 * Helper pour brancher une session Electron — à appeler depuis le main process.
 * NOTE : cette fonction prend `session` en `unknown` pour ne pas dépendre du
 * type Electron à la compilation (le package n'a pas electron en dep).
 */
export function attachToElectronSession(
  session: { webRequest: { onBeforeRequest(filter: object, listener: (details: object, cb: (response: object) => void) => void): void } },
  config: FirewallConfig,
): void {
  session.webRequest.onBeforeRequest({}, (details, cb) => {
    const result = decideElectronRequest(
      details as { url: string; method?: string; uploadData?: { bytes?: Uint8Array }[] },
      config,
    );
    if (result.decision === "allow") {
      cb({ cancel: false });
    } else {
      config.auditSink?.onBlocked({
        request: { url: (details as { url: string }).url, source: "electron-webrequest" },
        result,
        blockedAt: new Date(),
      });
      cb({ cancel: true });
    }
  });
}
