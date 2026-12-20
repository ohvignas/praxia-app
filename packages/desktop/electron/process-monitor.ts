// process-monitor.ts
// Énumère les applications macOS par mémoire (RSS) et permet de quitter une app
// proprement (Apple Event « quit » → laisse l'app proposer d'enregistrer). Sert
// le panneau de santé perf : « quelle app fermer ». macOS uniquement.
//
// ⚠️ Honnêteté : le RSS surcompte la mémoire partagée (mêmes octets comptés par
// plusieurs process), exactement comme le Moniteur d'activité. Le CLASSEMENT
// « qui consomme le plus » est fiable ; la valeur absolue est une estimation.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileP = promisify(execFile);
const KIB = 1024;

export interface AppUsage {
  /** Nom du bundle (`Safari`, `Google Chrome`) — sert aussi à quitter par Apple Event. */
  name: string;
  /** PID du plus gros process du groupe (représentatif, pour debug/affichage). */
  pid: number;
  /** RSS agrégé du bundle, en octets (estimation : surcompte le partagé). */
  rssBytes: number;
}

/** Extrait le nom du bundle `*.app` racine d'un chemin d'exécutable (premier `.app`). */
export function extractAppName(commPath: string): string | null {
  const m = commPath.match(/\/([^/]+)\.app\//);
  return m?.[1] ?? null;
}

/**
 * Agrège la sortie de `ps -xo pid=,rss=,comm=` par bundle `.app`. Ignore les
 * process sans `.app` (daemons/CLI : rien à « fermer »), exclut `excludeNames`
 * (sa propre app), trie par RSS décroissant et coupe à `limit`. PUR.
 */
export function parseTopApps(psStdout: string, excludeNames: string[], limit: number): AppUsage[] {
  const exclude = new Set(excludeNames);
  // name -> { rssKib total, pid+rssKib du plus gros process du groupe }
  const groups = new Map<string, { rssKib: number; topPid: number; topRssKib: number }>();

  for (const line of psStdout.split("\n")) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(.*\S)\s*$/);
    if (m === null) continue;
    const [, pidStr, rssStr, commPath] = m;
    if (pidStr === undefined || rssStr === undefined || commPath === undefined) continue;
    const pid = Number(pidStr);
    const rssKib = Number(rssStr);
    const name = extractAppName(commPath);
    if (name === null || exclude.has(name)) continue;

    const g = groups.get(name);
    if (g === undefined) {
      groups.set(name, { rssKib, topPid: pid, topRssKib: rssKib });
    } else {
      g.rssKib += rssKib;
      if (rssKib > g.topRssKib) {
        g.topRssKib = rssKib;
        g.topPid = pid;
      }
    }
  }

  return [...groups.entries()]
    .map(([name, g]) => ({ name, pid: g.topPid, rssBytes: g.rssKib * KIB }))
    .sort((a, b) => b.rssBytes - a.rssBytes)
    .slice(0, limit);
}

/** Échappe un nom pour l'insérer comme littéral chaîne AppleScript (anti-injection). */
export function appleScriptQuote(name: string): string {
  return `"${name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Valide l'argument qui traverse l'IPC avant de l'injecter dans osascript. */
export function isSafeAppName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length >= 1 &&
    name.length <= 100 &&
    // Refuse les caractères de contrôle (newline/CR/etc.) — anti-injection AppleScript.
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(name)
  );
}

/** Parse la sortie de `sysctl -n kern.memorystatus_vm_pressure_level` (1/2/4). PUR. */
export function parsePressureLevel(stdout: string): number | null {
  const n = Number.parseInt(stdout.trim(), 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * Verdict de pression mémoire de macOS (1=normal, 2=warning, 4=critical), via
 * sysctl (pas de sudo). C'est le signal AUTORITATIF de la santé mémoire sur macOS
 * (la RAM « libre » et le swap sont trompeurs). null hors macOS / en cas d'échec.
 */
export async function readMemoryPressureLevel(): Promise<number | null> {
  if (process.platform !== "darwin") return null;
  try {
    const { stdout } = await execFileP("sysctl", ["-n", "kern.memorystatus_vm_pressure_level"]);
    return parsePressureLevel(stdout);
  } catch {
    return null;
  }
}

/** Top apps par RSS (macOS). [] hors macOS ou en cas d'échec (best-effort). */
export async function listTopApps(excludeNames: string[], limit: number): Promise<AppUsage[]> {
  if (process.platform !== "darwin") return [];
  try {
    const { stdout } = await execFileP("ps", ["-xo", "pid=,rss=,comm="], {
      maxBuffer: 8 * 1024 * 1024,
    });
    return parseTopApps(stdout, excludeNames, limit);
  } catch {
    return [];
  }
}

/**
 * Quitte une app par son nom via Apple Event `quit` (gracieux : l'app peut
 * proposer d'enregistrer). macOS uniquement. L'appelant DOIT avoir validé `name`
 * via `isSafeAppName` et confirmé l'intention utilisateur en amont.
 */
export async function quitAppByName(name: string): Promise<{ ok: boolean }> {
  if (process.platform !== "darwin") return { ok: false };
  try {
    await execFileP("osascript", ["-e", `tell application ${appleScriptQuote(name)} to quit`]);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
