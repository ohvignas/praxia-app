import type { EventEmitter } from "node:events";
import { app, type BrowserWindow } from "electron";
import { autoUpdater } from "electron-updater";

export type AppUpdateState = {
  status: "checking" | "available" | "none" | "downloading" | "downloaded" | "error";
  version?: string;
  percent?: number;
  /** Notes de release portées par le feed d'auto-update (hors-ligne, sans requête portail). */
  notes?: string[];
};

type UpdaterEvent =
  | "checking-for-update"
  | "update-available"
  | "update-not-available"
  | "download-progress"
  | "update-downloaded"
  | "error";

/** Normalise releaseNotes depuis electron-updater.
 *  Format réel : string (bloc multi-lignes) OU Array<{version:string,note:string|null}>.
 *  Renvoie undefined si absent ou résultat vide après filtrage. */
function parseReleaseNotes(raw: unknown): string[] | undefined {
  if (typeof raw === "string") {
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return lines.length ? lines : undefined;
  }
  if (Array.isArray(raw)) {
    const lines = (raw as Array<{ note?: unknown }>)
      .map((entry) => (typeof entry.note === "string" ? entry.note.trim() : ""))
      .filter(Boolean);
    return lines.length ? lines : undefined;
  }
  return undefined;
}

// Pur (testable) : un événement electron-updater → l'état affiché par le bandeau.
export function mapUpdaterEventToState(event: UpdaterEvent, payload: unknown): AppUpdateState {
  const p = (payload ?? {}) as { version?: unknown; percent?: unknown; releaseNotes?: unknown };
  const version = typeof p.version === "string" ? p.version : undefined;
  switch (event) {
    case "checking-for-update":
      return { status: "checking" };
    case "update-available": {
      const notes = parseReleaseNotes(p.releaseNotes);
      return { status: "available", ...(version && { version }), ...(notes && { notes }) };
    }
    case "update-not-available":
      return { status: "none" };
    case "download-progress":
      return { status: "downloading", percent: Math.round(Number(p.percent) || 0) };
    case "update-downloaded": {
      const notes = parseReleaseNotes(p.releaseNotes);
      return { status: "downloaded", ...(version && { version }), ...(notes && { notes }) };
    }
    case "error":
      return { status: "error" };
  }
}

let wired = false;

// Branche electron-updater. No-op hors app packagée (pas d'app-update.yml en dev).
// Fail-safe : toute erreur est avalée + tracée ; ne plante JAMAIS le boot.
export function initAppUpdater(getWindow: () => BrowserWindow | null): void {
  if (!app.isPackaged || wired) return;
  wired = true;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;

  const push = (state: AppUpdateState) => {
    try {
      getWindow()?.webContents.send("app-update:state", state);
    } catch {
      /* fenêtre détruite → ignore */
    }
  };
  const events: UpdaterEvent[] = [
    "checking-for-update",
    "update-available",
    "update-not-available",
    "download-progress",
    "update-downloaded",
  ];
  // `AppUpdater.on` est surchargé par nom d'événement littéral ; une variable union ne
  // résout pas les surcharges. On passe par l'interface EventEmitter pour la boucle.
  const emitter = autoUpdater as unknown as EventEmitter;
  for (const event of events) {
    emitter.on(event, (payload: unknown) => push(mapUpdaterEventToState(event, payload)));
  }
  autoUpdater.on("error", (err: unknown) => {
    process.stderr.write(`[app-update] ${String(err)}\n`);
    push({ status: "error" });
  });
}

export async function checkForAppUpdate(): Promise<void> {
  if (!app.isPackaged) return;
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    process.stderr.write(`[app-update] check failed: ${String(err)}\n`);
  }
}

export function installDownloadedAppUpdate(): void {
  try {
    autoUpdater.quitAndInstall();
  } catch (err) {
    process.stderr.write(`[app-update] quitAndInstall failed: ${String(err)}\n`);
  }
}
