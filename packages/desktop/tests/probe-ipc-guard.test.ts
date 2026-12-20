// Mode sonde : refus par défaut de tout canal IPC au niveau de `secureIpc` (electron/probe-ipc.ts).
// Partie statique : inventaire des canaux enregistrés dans `electron/**/*.ts` (le processus principal ne s'exécute pas
// hors Electron, on lit son texte) et preuve que tout passe par le `secureIpc` gardé de main.ts.
// Partie exécution : chaque canal inventorié, passé dans `guardIpcForProbe(faux, true)`, est refusé, sauf la liste
// blanche `PROBE_ALLOWED_CHANNELS`, exactement.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { SecureIpc } from "../electron/ipc-guard";
import { ONLINE_PROVIDER_CHANNELS } from "../electron/online-provider-ipc";
import { PROBE_ALLOWED_CHANNELS, guardIpcForProbe, windowOpenOpensExternally } from "../electron/probe-ipc";

const electronDir = path.join(__dirname, "..", "electron");
// Les deux enveloppes elles-mêmes (elles relaient un canal variable) : exclues du relevé des enregistrements.
const WRAPPERS = new Set(["ipc-guard.ts", "probe-ipc.ts"]);

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return tsFiles(full);
    return entry.isFile() && entry.name.endsWith(".ts") ? [full] : [];
  });
}

const files = tsFiles(electronDir).map((full) => ({
  rel: path.relative(electronDir, full),
  text: readFileSync(full, "utf8"),
}));
const main = readFileSync(path.join(electronDir, "main.ts"), "utf8");

// Retire les commentaires de ligne et de bloc hors chaînes ("…", '…', `…`) ; les fins de ligne restent.
function stripComments(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? src.length : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}
const mainCode = stripComments(main);

type Method = "handle" | "on";
interface Registration {
  file: string;
  method: Method;
  channel: string;
}

const CALL = /\b(?:secureIpc|ipc)\.(handle|on)\(\s*/g;
const LITERAL = /^(?:"([^"\\]+)"|'([^'\\]+)'|(ONLINE_PROVIDER_CHANNELS\.[A-Za-z_$][\w$]*))/;
const onlineProviderChannelsExists = files.some((f) => /\bONLINE_PROVIDER_CHANNELS\b\s*=/.test(f.text));

const registrations: Registration[] = [];
const nonLiteral: string[] = [];
for (const f of files) {
  if (WRAPPERS.has(f.rel)) continue;
  for (const m of f.text.matchAll(CALL)) {
    const rest = f.text.slice((m.index ?? 0) + m[0].length);
    const lit = LITERAL.exec(rest);
    if (lit === null || (lit[3] !== undefined && !onlineProviderChannelsExists)) {
      nonLiteral.push(`${f.rel}: ${rest.slice(0, 60).split("\n")[0]}`);
      continue;
    }
    // ONLINE_PROVIDER_CHANNELS.x : résolu par la constante exportée (objet `as const` de littéraux).
    let channel = lit[1] ?? lit[2] ?? "";
    if (lit[3] !== undefined) {
      const key = lit[3].slice("ONLINE_PROVIDER_CHANNELS.".length);
      const resolved = (ONLINE_PROVIDER_CHANNELS as Record<string, unknown>)[key];
      if (typeof resolved !== "string") throw new Error(`${f.rel} : ${lit[3]} n'est pas un canal connu`);
      channel = resolved;
    }
    registrations.push({ file: f.rel, method: m[1] as Method, channel });
  }
}
const inventory = new Set(registrations.map((r) => r.channel));

// Les 9 canaux non gardés au cas par cas relevés sur main 054e5712 (réseau, ouverture externe ou écriture).
const UNGUARDED_BEFORE = [
  "praxia:set-notify-preference",
  "praxia:set-idle-lock",
  "praxia:mcp-set-settings",
  "praxia:open-portal",
  "praxia:oauth-microsoft",
  "praxia:oauth-google",
  "praxia:premium-checkout",
  "praxia:vault-status",
  "praxia:install-model",
];
// Canaux ajoutés par l'accueil U4-a (#653) : fournisseurs d'IA en ligne, charte d'usage, état de l'accueil.
const U4A_CHANNELS = [
  ...Object.values(ONLINE_PROVIDER_CHANNELS),
  "praxia:charter-status",
  "praxia:charter-accept",
  "praxia:save-charter-copy",
  "praxia:charter-revoke",
  "praxia:charter-finalize",
  "praxia:onboarding-state",
];
// Canaux qui gardent aussi leur propre garde (réseau coupé en sonde), en plus du refus par défaut.
const INTERNAL_GUARD = ["praxia:get-release-notes", "praxia:legal-api-health", "praxia:legal-release-notes"];

function fakeIpc() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const ipc: SecureIpc = {
    handle(channel, handler) {
      handlers.set(channel, handler as (...args: unknown[]) => unknown);
    },
    on(channel, handler) {
      listeners.set(channel, handler as (...args: unknown[]) => void);
    },
  };
  return { ipc, handlers, listeners };
}

describe("probe-ipc — relevé statique des canaux", () => {
  it("inventaire non vide, premier argument toujours littéral", () => {
    expect(nonLiteral).toEqual([]);
    expect(inventory.size).toBeGreaterThan(40);
  });

  it("ipcMain n'est utilisé que dans main.ts et ipc-guard.ts", () => {
    const users = files.filter((f) => /\bipcMain\b/.test(f.text)).map((f) => f.rel);
    expect(users.sort()).toEqual(["ipc-guard.ts", "main.ts"]);
  });

  it("main.ts (sans commentaires) : ipcMain seulement dans l'import et dans createSecureIpc(ipcMain, …)", () => {
    const at = [...mainCode.matchAll(/\bipcMain\b/g)].map((m) => m.index ?? -1);
    expect(at).toHaveLength(2);
    const importStart = mainCode.lastIndexOf("import {", at[0]);
    const importEnd = mainCode.indexOf('} from "electron";', importStart);
    expect(at[0]).toBeGreaterThan(importStart);
    expect(at[0]).toBeLessThan(importEnd);
    expect(mainCode.slice(importStart, importEnd)).not.toContain(";");
    expect(mainCode.slice(at[1] - "createSecureIpc(".length, at[1] + "ipcMain,".length)).toBe("createSecureIpc(ipcMain,");
  });

  it("electron/**/*.ts hors enveloppes : aucun autre point d'entrée IPC", () => {
    const FORBIDDEN = [
      /\.ipc\.(?:handle|handleOnce|on|once)\(/,
      /\bMessageChannelMain\b/,
      /\b(?:ipcMain|secureIpc|ipc)\.(?:once|handleOnce)\(/,
    ];
    const hits = files
      .filter((f) => !WRAPPERS.has(f.rel))
      .flatMap((f) => {
        const code = stripComments(f.text);
        return FORBIDDEN.filter((re) => re.test(code)).map((re) => `${f.rel}: ${re.source}`);
      });
    expect(hits).toEqual([]);
  });

  it("chaque register*Ipc( reçoit secureIpc", () => {
    const calls = files.flatMap((f) =>
      [...f.text.matchAll(/(?<!function )\bregister[A-Za-z]*Ipc\(\s*([^,)\s]*)/g)].map((m) => `${f.rel}:${m[1]}`),
    );
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const c of calls) expect(c).toMatch(/:secureIpc$/);
  });

  it("guardIpcForProbe( posé après `probeDir =` et avant le 1er enregistrement", () => {
    expect(main).toContain(
      "const secureIpc = guardIpcForProbe(createSecureIpc(ipcMain, isDev, trustedRendererUrl), probeDir !== null);",
    );
    const guardAt = main.indexOf("guardIpcForProbe(");
    const probeSetAt = main.indexOf("probeDir = probe.dir");
    expect(probeSetAt).toBeGreaterThan(0);
    expect(guardAt).toBeGreaterThan(probeSetAt);
    const firstRegistration = Math.min(
      ...[/\bsecureIpc\.(?:handle|on)\(/, /(?<!function )\bregister[A-Za-z]*Ipc\(/].map((re) => {
        const m = re.exec(main);
        return m === null ? Number.POSITIVE_INFINITY : m.index;
      }),
    );
    expect(guardAt).toBeLessThan(firstRegistration);
  });
});

describe("probe-ipc — exécution de la garde", () => {
  it("hors sonde : identité", () => {
    const { ipc } = fakeIpc();
    expect(guardIpcForProbe(ipc, false)).toBe(ipc);
  });

  it("en sonde : tout canal inventorié est refusé sauf la liste blanche, exactement", () => {
    const { ipc, handlers, listeners } = fakeIpc();
    const guarded = guardIpcForProbe(ipc, true);
    for (const r of registrations) {
      if (r.method === "handle") guarded.handle(r.channel, () => "ok");
      else guarded.on(r.channel, () => undefined);
    }
    const exempt = new Set<string>();
    for (const r of registrations) {
      if (r.method === "handle") {
        const h = handlers.get(r.channel);
        expect(h, `handler absent : ${r.channel}`).toBeTypeOf("function");
        let threw: unknown = null;
        try {
          expect(h?.({})).toBe("ok");
          exempt.add(r.channel);
        } catch (err) {
          threw = err;
        }
        if (threw !== null) expect((threw as Error).message).toBe(`Mode sonde : canal ${r.channel} refusé`);
      } else if (listeners.has(r.channel)) {
        exempt.add(r.channel);
      }
    }
    expect([...exempt].sort()).toEqual(Object.keys(PROBE_ALLOWED_CHANNELS).sort());
    for (const ch of Object.keys(PROBE_ALLOWED_CHANNELS)) expect(inventory.has(ch), ch).toBe(true);
  });

  it("en sonde : `on` d'un canal non autorisé n'est pas enregistré", () => {
    const { ipc, listeners } = fakeIpc();
    guardIpcForProbe(ipc, true).on("praxia:user-activity", () => undefined);
    expect(listeners.size).toBe(0);
  });

  it("les 9 canaux non gardés relevés sur main sont refusés nommément", () => {
    const { ipc, handlers } = fakeIpc();
    const guarded = guardIpcForProbe(ipc, true);
    for (const ch of UNGUARDED_BEFORE) {
      expect(inventory.has(ch), `canal disparu de l'inventaire : ${ch}`).toBe(true);
      expect(Object.keys(PROBE_ALLOWED_CHANNELS)).not.toContain(ch);
      guarded.handle(ch, () => "ok");
      expect(() => handlers.get(ch)?.({})).toThrow(`Mode sonde : canal ${ch} refusé`);
    }
  });

  it("les canaux de l'accueil U4-a (fournisseurs en ligne, charte, onboarding-state) sont refusés nommément", () => {
    expect(Object.values(ONLINE_PROVIDER_CHANNELS)).toHaveLength(10);
    const { ipc, handlers } = fakeIpc();
    const guarded = guardIpcForProbe(ipc, true);
    for (const ch of U4A_CHANNELS) {
      expect(inventory.has(ch), `canal absent de l'inventaire : ${ch}`).toBe(true);
      expect(Object.keys(PROBE_ALLOWED_CHANNELS)).not.toContain(ch);
      guarded.handle(ch, () => "ok");
      expect(() => handlers.get(ch)?.({})).toThrow(`Mode sonde : canal ${ch} refusé`);
    }
  });

  it("les 3 canaux à garde interne testent probeDir !== null dans leur handler", () => {
    for (const ch of INTERNAL_GUARD) {
      const start = main.indexOf(`secureIpc.handle("${ch}"`);
      expect(start, ch).toBeGreaterThan(0);
      const ends = ["\n});", "\n);"].map((e) => main.indexOf(e, start)).filter((i) => i > 0);
      const body = main.slice(start, Math.min(...ends));
      expect(body, ch).toContain("probeDir !== null");
    }
  });

  it("liste blanche vide et figée : OnboardingGate bloque tout l'arbre en sonde, aucun canal n'y est atteint", () => {
    expect(Object.keys(PROBE_ALLOWED_CHANNELS)).toEqual([]);
    expect(Object.isFrozen(PROBE_ALLOWED_CHANNELS)).toBe(true);
  });

  it("chaque canal autorisé porte une justification", () => {
    for (const [ch, why] of Object.entries(PROBE_ALLOWED_CHANNELS)) expect(why.trim().length, ch).toBeGreaterThan(10);
  });
});

const WINDOW_OPEN_GUARD = "if (!windowOpenOpensExternally(url, probeDir !== null)) return;";

describe("probe-ipc — ouverture externe hors IPC", () => {
  it("windowOpenOpensExternally : https seul hors sonde, jamais en sonde", () => {
    expect(windowOpenOpensExternally("https://praxia.legal/docs", false)).toBe(true);
    for (const url of ["http://praxia.legal", "file:///etc/passwd", "app://praxia/x", "javascript:alert(1)", "pas une url"]) {
      expect(windowOpenOpensExternally(url, false), url).toBe(false);
    }
    expect(windowOpenOpensExternally("https://praxia.legal/docs", true)).toBe(false);
  });

  it("main.ts : setWindowOpenHandler passe par createWindowOpenHandler (refus toujours) et la garde de sonde", () => {
    const start = mainCode.indexOf("contents.setWindowOpenHandler(");
    expect(start).toBeGreaterThan(0);
    const body = mainCode.slice(start, mainCode.indexOf("\n  );", start));
    expect(body).toContain("createWindowOpenHandler((url) => {");
    expect(body).toContain(WINDOW_OPEN_GUARD);
    expect(body.indexOf(WINDOW_OPEN_GUARD)).toBeLessThan(body.indexOf("openExternalSafely("));
  });

  it("main.ts : chaque ouverture externe (shell.openExternal, openExternalSafely) est derrière la garde ou dans un handler secureIpc refusé en sonde", () => {
    const allowed = Object.keys(PROBE_ALLOWED_CHANNELS);
    const sites = [...mainCode.matchAll(/\b(?:shell\.openExternal|openExternalSafely)\(/g)].map((m) => m.index ?? -1);
    expect(sites.length).toBeGreaterThan(0);
    for (const at of sites) {
      const lineStart = mainCode.lastIndexOf("\n", at);
      const line = mainCode.slice(lineStart + 1, mainCode.indexOf("\n", at));
      const previous = mainCode.slice(mainCode.lastIndexOf("\n", lineStart - 1) + 1, lineStart);
      if (line.includes("void openExternalSafely(url, BrowserWindow.fromWebContents(contents))")) {
        expect(previous.trim(), line).toBe(WINDOW_OPEN_GUARD);
        continue;
      }
      // Dépendance passée à un module enregistré sur le secureIpc gardé (register*Ipc(secureIpc, {…})) : admise si,
      // dans ce module, `deps.openExternal` n'est lu que dans un handler `ipc.handle(` (donc refusé en sonde).
      const moduleAt = mainCode.lastIndexOf("\nconst onlineProviderIpc = registerOnlineProviderIpc(secureIpc, {", at);
      if (moduleAt > 0 && !mainCode.slice(moduleAt, at).includes("\n});")) {
        const mod = stripComments(files.find((f) => f.rel === "online-provider-ipc.ts")?.text ?? "");
        const uses = [...mod.matchAll(/\bdeps\.openExternal\b/g)].map((m) => m.index ?? -1);
        expect(uses.length, line).toBeGreaterThan(0);
        for (const use of uses) {
          const inHandler = mod.lastIndexOf("\n  ipc.handle(", use);
          expect(inHandler, line).toBeGreaterThan(0);
          expect(mod.slice(inHandler, use), line).not.toContain("\n  });");
          const key = /^\n  ipc\.handle\(ONLINE_PROVIDER_CHANNELS\.([A-Za-z_$][\w$]*)/.exec(mod.slice(inHandler))?.[1];
          expect(key, line).toBeDefined();
          expect(allowed, line).not.toContain((ONLINE_PROVIDER_CHANNELS as Record<string, string>)[key ?? ""]);
        }
        continue;
      }
      const handlerAt = mainCode.lastIndexOf("\nsecureIpc.handle(", at);
      expect(handlerAt, line).toBeGreaterThan(0);
      expect(mainCode.slice(handlerAt, at), line).not.toContain("\n});");
      const channel = /^\nsecureIpc\.handle\("([^"]+)"/.exec(mainCode.slice(handlerAt))?.[1];
      expect(channel, line).toBeDefined();
      expect(allowed, line).not.toContain(channel);
    }
  });

  it("main.ts : le menu reçoit probe: probeDir !== null", () => {
    expect(mainCode).toContain(
      'applyAppMenu({ appName: "Praxia", isMac: process.platform === "darwin", probe: probeDir !== null });',
    );
  });
});
