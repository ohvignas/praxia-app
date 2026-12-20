import { createRequire } from "node:module";
import { syncBuiltinESMExports } from "node:module";
import { afterEach } from "vitest";

/**
 * Verrou réseau commun aux tests des packages du pack (T14-h) : praxia-pack-ops, praxia-legal-pack-builder,
 * praxia-legal-server-index. Référencé par `setupFiles` de chaque vitest.config.ts.
 *
 * - fetch global, undici (fetch/request/Agent.dispatch), http/https request/get, net/tls connect : tout échoue avec
 *   "network disabled in tests" et la tentative est notée ; afterEach fait échouer le test même si l'erreur a été avalée.
 * - child_process : lancer fly / flyctl / wrangler lève ; les autres commandes (bash, sqlite…) restent permises.
 * - purge des jetons de l'environnement (plus aucun vrai jeton lisible par accident).
 * Échappatoire explicite : `vi.stubGlobal("fetch", …)` ou un fake injecté par le test.
 * Aucun test des trois packages ne démarre de serveur local : tout est bloqué, loopback compris.
 */
export const NETWORK_DISABLED = "network disabled in tests";

const SECRET_ENV: RegExp[] = [
  /^FLY_API_TOKEN$/,
  /^FLY_.*_API_TOKEN$/,
  /^FLY_ACCESS_TOKEN$/,
  /^OPENROUTER_API_KEY$/,
  /^R2_.*_ACCESS_KEY_ID$/,
  /^R2_.*_SECRET_ACCESS_KEY$/,
  /^CLOUDFLARE_API_TOKEN$/,
  /^BUNNY_/,
  /^PISTE_CLIENT_SECRET$/,
];

export function scrubSecretEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const removed: string[] = [];
  for (const key of Object.keys(env)) {
    if (SECRET_ENV.some((re) => re.test(key))) {
      delete env[key];
      removed.push(key);
    }
  }
  return removed;
}

export const FORBIDDEN_COMMANDS = new Set(["fly", "flyctl", "wrangler"]);

function baseName(cmd: string): string {
  return (cmd.split("/").pop() ?? cmd).replace(/\.(cmd|exe)$/i, "");
}

/** Vrai si la commande (ou, pour une chaîne shell, un de ses mots de commande) est fly/flyctl/wrangler. */
export function isForbiddenCommand(command: unknown, args: unknown = []): boolean {
  if (typeof command !== "string") return false;
  if (FORBIDDEN_COMMANDS.has(baseName(command.trim().split(/\s+/)[0] ?? ""))) return true;
  const argv = Array.isArray(args) ? args.filter((a): a is string => typeof a === "string") : [];
  const isShell = /(^|\/)(ba|z|da|k)?sh$/.test(command) || command.split(/\s+/).length > 1;
  const scripts: string[] = [];
  if (/(^|\/)(ba|z|da|k)?sh$/.test(command)) {
    const i = argv.findIndex((a) => /^-[a-z]*c$/.test(a));
    if (i >= 0 && argv[i + 1] !== undefined) scripts.push(argv[i + 1] as string);
  } else if (isShell) {
    scripts.push(command);
  }
  return scripts.some((s) => s.split(/[;&|\n()`]|\$\(/).some((seg) => {
    const words = seg.trim().replace(/^(sudo|exec|command|env)\s+/, "").split(/\s+/);
    return FORBIDDEN_COMMANDS.has(baseName(words[0] ?? ""));
  }));
}

const leaks: string[] = [];
(globalThis as { __praxiaNetworkLeaks?: string[] }).__praxiaNetworkLeaks = leaks;

function blocked(what: string): Error {
  leaks.push(what);
  return new Error(`${NETWORK_DISABLED}: ${what}`);
}

function describeTarget(arg: unknown): string {
  if (typeof arg === "string") return arg;
  if (arg instanceof URL) return arg.href;
  if (arg && typeof arg === "object") {
    const o = arg as { url?: unknown; href?: unknown; host?: unknown; hostname?: unknown; port?: unknown; origin?: unknown; path?: unknown };
    const direct = o.url ?? o.href ?? o.origin;
    if (direct !== undefined) return String(direct);
    return `${String(o.hostname ?? o.host ?? "?")}${o.port !== undefined ? `:${String(o.port)}` : ""}${o.path !== undefined ? String(o.path) : ""}`;
  }
  return String(arg);
}

const require = createRequire(import.meta.url);
type AnyFn = (...a: unknown[]) => unknown;
type Mutable = Record<string, unknown>;

// fetch global
globalThis.fetch = ((input: unknown) => Promise.reject(blocked(`fetch ${describeTarget(input)}`))) as typeof fetch;

// http / https
for (const name of ["node:http", "node:https"]) {
  const mod = require(name) as Mutable;
  for (const fn of ["request", "get"]) {
    mod[fn] = (...a: unknown[]) => {
      throw blocked(`${name}.${fn} ${describeTarget(a[0])}`);
    };
  }
}

// net / tls
const net = require("node:net") as Mutable;
for (const fn of ["connect", "createConnection"]) {
  net[fn] = (...a: unknown[]) => {
    throw blocked(`net.${fn} ${describeTarget(a[0])}`);
  };
}
const tls = require("node:tls") as Mutable;
tls.connect = (...a: unknown[]) => {
  throw blocked(`tls.connect ${describeTarget(a[0])}`);
};

// undici (si résoluble depuis le package courant ; absent = rien à patcher)
for (const spec of ["undici"]) {
  try {
    const undici = require(require.resolve(spec, { paths: [process.cwd()] })) as Mutable;
    for (const fn of ["fetch", "request", "stream", "pipeline", "connect", "upgrade"]) {
      if (typeof undici[fn] === "function") {
        undici[fn] = (...a: unknown[]) => Promise.reject(blocked(`undici.${fn} ${describeTarget(a[0])}`));
      }
    }
    const Agent = undici.Agent as { prototype?: Mutable } | undefined;
    if (Agent?.prototype) {
      Agent.prototype.dispatch = (opts: unknown) => {
        throw blocked(`undici Agent.dispatch ${describeTarget(opts)}`);
      };
    }
  } catch {
    /* undici non installé : rien à bloquer */
  }
}

// child_process : fly / flyctl / wrangler interdits, le reste passe
const cp = require("node:child_process") as Mutable;
for (const fn of ["spawn", "exec", "execFile", "spawnSync", "execSync", "execFileSync", "fork"]) {
  const original = cp[fn] as AnyFn | undefined;
  if (!original) continue;
  const wrapped = function (this: unknown, ...a: unknown[]) {
    const args = typeof a[1] === "object" && Array.isArray(a[1]) ? a[1] : [];
    if (isForbiddenCommand(a[0], args)) throw blocked(`child_process.${fn} ${String(a[0])} ${args.join(" ")}`.trim());
    return original.apply(this, a);
  };
  // garde promisify(execFile/exec) : le symbole custom doit survivre
  for (const sym of Object.getOwnPropertySymbols(original)) {
    Object.defineProperty(wrapped, sym, Object.getOwnPropertyDescriptor(original, sym) as PropertyDescriptor);
  }
  cp[fn] = wrapped;
}

syncBuiltinESMExports();
scrubSecretEnv();

afterEach(() => {
  if (leaks.length === 0) return;
  const what = leaks.splice(0).join(", ");
  throw new Error(`${NETWORK_DISABLED}: a test reached the network or a forbidden command (${what})`);
});
