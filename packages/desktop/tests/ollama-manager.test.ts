// Tests pour OllamaManager — lifecycle spawn / healthcheck / stop.
//
// On n'exécute jamais un vrai binaire Ollama : on injecte un fake spawn et un
// fake fetch dans le constructeur. Cela permet de tester :
//   - le binaire et args utilisés
//   - les variables d'environnement (notamment OLLAMA_HOST=127.0.0.1)
//   - l'URL exacte du healthcheck
//   - le signal SIGTERM envoyé au stop
//   - la résilience quand le serveur n'est pas healthy
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

import { OllamaManager, parsePsOutput, reapOrphanedEmbeddedOllama } from "../electron/ollama-manager";

interface SpawnCall {
  command: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  stdio: unknown;
}

function makeFakeChild(): EventEmitter & {
  kill: ReturnType<typeof vi.fn>;
  pid: number;
} {
  const ee = new EventEmitter() as EventEmitter & {
    kill: ReturnType<typeof vi.fn>;
    pid: number;
  };
  ee.kill = vi.fn();
  ee.pid = 12345;
  return ee;
}

async function stopCleanly(manager: OllamaManager, child: EventEmitter): Promise<void> {
  const stopped = manager.stop();
  child.emit("exit", 0, null);
  await stopped;
}

describe("OllamaManager", () => {
  it("spawne le binaire avec OLLAMA_HOST=127.0.0.1 dans l'environnement", async () => {
    const calls: SpawnCall[] = [];
    const child = makeFakeChild();
    const fakeSpawn = vi.fn((command: string, args: readonly string[], options: { env: NodeJS.ProcessEnv; stdio: unknown }) => {
      calls.push({ command, args, env: options.env, stdio: options.stdio });
      return child;
    });
    const fakeFetch = vi.fn(async () => new Response(JSON.stringify({ version: "0.4.7" }), { status: 200 }));

    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      host: "127.0.0.1",
      port: 11434,
      contextLength: 8192,
      spawn: fakeSpawn as never,
      fetch: fakeFetch,
      stopTimeoutMs: 1,
    });

    await manager.start();

    expect(fakeSpawn).toHaveBeenCalledTimes(1);
    expect(calls[0]?.command).toBe("/fake/ollama");
    expect(calls[0]?.args).toEqual(["serve"]);
    // Format Ollama : "host:port". Doit commencer par 127.0.0.1 → bind localhost only.
    expect(calls[0]?.env.OLLAMA_HOST).toBe("127.0.0.1:11434");
    expect(calls[0]?.env.OLLAMA_HOST?.startsWith("127.0.0.1")).toBe(true);
    expect(calls[0]?.env.OLLAMA_NO_CLOUD).toBe("1");
    // 2 requêtes servies en parallèle (sinon les embeddings concurrents du
    // pipeline d'ingestion se re-sérialisent côté serveur).
    expect(calls[0]?.env.OLLAMA_NUM_PARALLEL).toBe("2");
    // Réglages mémoire/perf pour Mac modestes : flash attention + cache KV
    // quantifié (moins de RAM contexte) + plafond de modèles résidents.
    expect(calls[0]?.env.OLLAMA_FLASH_ATTENTION).toBe("1");
    expect(calls[0]?.env.OLLAMA_KV_CACHE_TYPE).toBe("q8_0");
    // Contexte explicite : l'auto-sizing d'Ollama (4k/32k/256k selon VRAM)
    // retombe à 4k sur 16 Go → prompt agent + outils + RAG tronqués, flux mort.
    // Désormais adaptatif (table RAM, cf. performance-advisor) — ici 8192 fourni.
    expect(calls[0]?.env.OLLAMA_CONTEXT_LENGTH).toBe("8192");
    expect(calls[0]?.env.OLLAMA_MAX_LOADED_MODELS).toBe("2");
    // Modèle déchargé de la RAM après 2 min d'inactivité (Mac 16 Go qui ramait avec 30 min).
    expect(calls[0]?.env.OLLAMA_KEEP_ALIVE).toBe("2m");
    // Ne doit pas être bindé sur 0.0.0.0 ni vide
    expect(calls[0]?.env.OLLAMA_HOST).not.toMatch(/^0\.0\.0\.0/);
    expect(calls[0]?.env.OLLAMA_HOST).not.toBe("");
    expect(calls[0]?.stdio).toEqual(["ignore", "ignore", "ignore"]);

    await stopCleanly(manager, child);
  });

  it("sans contextLength fourni → défaut 8192", async () => {
    const calls: SpawnCall[] = [];
    const child = makeFakeChild();
    const fakeSpawn = vi.fn((command: string, args: readonly string[], options: { env: NodeJS.ProcessEnv; stdio: unknown }) => {
      calls.push({ command, args, env: options.env, stdio: options.stdio });
      return child;
    });

    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      spawn: fakeSpawn as never,
      stopTimeoutMs: 1,
    });

    await manager.start();

    expect(calls[0]?.env.OLLAMA_CONTEXT_LENGTH).toBe("8192");

    await stopCleanly(manager, child);
  });

  it("force le stockage des modèles dans le dossier Praxia quand fourni", async () => {
    const calls: SpawnCall[] = [];
    const child = makeFakeChild();
    const fakeSpawn = vi.fn((command: string, args: readonly string[], options: { env: NodeJS.ProcessEnv; stdio: unknown }) => {
      calls.push({ command, args, env: options.env, stdio: options.stdio });
      return child;
    });

    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      modelsDir: "/Volumes/Cabinet/Praxia/ollama/models",
      spawn: fakeSpawn as never,
      stopTimeoutMs: 1,
    });

    await manager.start();

    expect(calls[0]?.env.OLLAMA_MODELS).toBe("/Volumes/Cabinet/Praxia/ollama/models");

    await stopCleanly(manager, child);
  });

  it("isole aussi le HOME Ollama dans le dossier Praxia quand fourni", async () => {
    const calls: SpawnCall[] = [];
    const child = makeFakeChild();
    const fakeSpawn = vi.fn((command: string, args: readonly string[], options: { env: NodeJS.ProcessEnv; stdio: unknown }) => {
      calls.push({ command, args, env: options.env, stdio: options.stdio });
      return child;
    });

    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      homeDir: "/Volumes/Cabinet/Praxia/ollama/home",
      modelsDir: "/Volumes/Cabinet/Praxia/ollama/models",
      spawn: fakeSpawn as never,
      stopTimeoutMs: 1,
    });

    await manager.start();

    expect(calls[0]?.env.HOME).toBe("/Volumes/Cabinet/Praxia/ollama/home");
    expect(calls[0]?.env.OLLAMA_MODELS).toBe("/Volumes/Cabinet/Praxia/ollama/models");

    await stopCleanly(manager, child);
  });

  it("refuse un host différent de 127.0.0.1", () => {
    expect(
      () =>
        new OllamaManager({
          binaryPath: "/fake/ollama",
          host: "0.0.0.0",
        }),
    ).toThrow("Ollama must bind to 127.0.0.1");
  });

  it("healthcheck hit exactement http://127.0.0.1:11434/api/version", async () => {
    const child = makeFakeChild();
    const fakeSpawn = vi.fn(() => child);
    const fakeFetch = vi.fn(async (url: string) => new Response(JSON.stringify({ version: "0.4.7" }), { status: 200 }));

    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      host: "127.0.0.1",
      port: 11434,
      spawn: fakeSpawn as never,
      fetch: fakeFetch as never,
      stopTimeoutMs: 1,
    });

    await manager.start();
    const ok = await manager.healthcheck();

    expect(ok).toBe(true);
    expect(fakeFetch).toHaveBeenCalled();
    const url = fakeFetch.mock.calls[0]?.[0];
    expect(url).toBe("http://127.0.0.1:11434/api/version");

    await stopCleanly(manager, child);
  });

  it("healthcheck renvoie false quand le fetch échoue (serveur down)", async () => {
    const child = makeFakeChild();
    const fakeSpawn = vi.fn(() => child);
    const fakeFetch = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });

    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      host: "127.0.0.1",
      port: 11434,
      spawn: fakeSpawn as never,
      fetch: fakeFetch,
      stopTimeoutMs: 1,
    });

    await manager.start();
    const ok = await manager.healthcheck();

    expect(ok).toBe(false);

    await stopCleanly(manager, child);
  });

  it("healthcheck renvoie false si statut HTTP non 2xx", async () => {
    const child = makeFakeChild();
    const fakeSpawn = vi.fn(() => child);
    const fakeFetch = vi.fn(async () => new Response("nope", { status: 503 }));

    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      host: "127.0.0.1",
      port: 11434,
      spawn: fakeSpawn as never,
      fetch: fakeFetch,
      stopTimeoutMs: 1,
    });

    await manager.start();
    const ok = await manager.healthcheck();
    expect(ok).toBe(false);

    await stopCleanly(manager, child);
  });

  it("stop() envoie SIGTERM au child, attend exit et met le statut à 'stopped'", async () => {
    const child = makeFakeChild();
    const fakeSpawn = vi.fn(() => child);
    const fakeFetch = vi.fn(async () => new Response("{}", { status: 200 }));

    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      host: "127.0.0.1",
      port: 11434,
      spawn: fakeSpawn as never,
      fetch: fakeFetch,
      stopTimeoutMs: 1000,
    });

    await manager.start();
    expect(manager.getStatus()).toBe("running");

    let resolved = false;
    const stopped = manager.stop().then(() => {
      resolved = true;
    });

    await Promise.resolve();

    expect(child.kill).toHaveBeenCalledWith("SIGTERM");
    expect(resolved).toBe(false);

    child.emit("exit", 0, null);
    await stopped;

    expect(manager.getStatus()).toBe("stopped");
  });

  it("force SIGKILL et rejette si SIGTERM ne nettoie pas le process", async () => {
    const child = makeFakeChild();
    const fakeSpawn = vi.fn(() => child);
    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      spawn: fakeSpawn as never,
      stopTimeoutMs: 1,
      forceStopTimeoutMs: 1,
    });

    await manager.start();

    await expect(manager.stop()).rejects.toThrow("Ollama process did not exit");
    expect(child.kill).toHaveBeenNthCalledWith(1, "SIGTERM");
    expect(child.kill).toHaveBeenNthCalledWith(2, "SIGKILL");
    expect(manager.getStatus()).toBe("crashed");
  });

  it("stop() est idempotent quand jamais démarré", async () => {
    const fakeSpawn = vi.fn();
    const fakeFetch = vi.fn();
    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      host: "127.0.0.1",
      port: 11434,
      spawn: fakeSpawn as never,
      fetch: fakeFetch as never,
    });

    await expect(manager.stop()).resolves.toBeUndefined();
    expect(manager.getStatus()).toBe("stopped");
  });

  it("start() est idempotent — appel double ne spawn qu'une fois", async () => {
    const child = makeFakeChild();
    const fakeSpawn = vi.fn(() => child);
    const fakeFetch = vi.fn(async () => new Response("{}", { status: 200 }));

    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      host: "127.0.0.1",
      port: 11434,
      spawn: fakeSpawn as never,
      fetch: fakeFetch,
      stopTimeoutMs: 1,
    });

    await manager.start();
    await manager.start();

    expect(fakeSpawn).toHaveBeenCalledTimes(1);

    await stopCleanly(manager, child);
  });

  it("gère l'événement error du child sans crash process", async () => {
    const child = makeFakeChild();
    const fakeSpawn = vi.fn(() => child);
    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      spawn: fakeSpawn as never,
    });

    await manager.start();

    expect(() => child.emit("error", new Error("EACCES"))).not.toThrow();
    expect(manager.getStatus()).toBe("crashed");
  });

  it("met le statut à 'crashed' si le child exit avant stop", async () => {
    const child = makeFakeChild();
    const fakeSpawn = vi.fn(() => child);
    const fakeFetch = vi.fn(async () => new Response("{}", { status: 200 }));

    const manager = new OllamaManager({
      binaryPath: "/fake/ollama",
      host: "127.0.0.1",
      port: 11434,
      spawn: fakeSpawn as never,
      fetch: fakeFetch,
    });

    await manager.start();
    child.emit("exit", 1, null);
    expect(manager.getStatus()).toBe("crashed");
  });
});

// Reaper d'Ollama embarqués ORPHELINS — corrige l'épuisement des ports 11434-11437.
// Quand l'app crashe / est SIGKILL / force-quit, `before-quit` ne s'exécute pas et le
// `ollama serve` enfant survit (reparenté à launchd → PPID 1). Run après run ils
// s'empilent jusqu'à épuiser les 4 ports candidats → `praxia:unlock` jette
// « Aucun port local disponible pour l'Ollama embarqué (11434, 11435, 11436, 11437) ».
const EMBEDDED_OLLAMA = "/Applications/Praxia.app/Contents/Resources/ollama/darwin-arm64/ollama";

describe("parsePsOutput", () => {
  it("parse pid/ppid/args depuis la sortie de `ps -axo pid=,ppid=,args=`", () => {
    const stdout = [
      "  27978     1 /Applications/Praxia.app/Contents/Resources/ollama/darwin-arm64/ollama serve",
      "  12413 12374 /Applications/Praxia.app/Contents/Frameworks/Praxia Helper (Renderer).app/Contents/MacOS/Praxia Helper (Renderer) --type=renderer",
      "    501     1 /opt/homebrew/bin/ollama serve",
      "",
    ].join("\n");
    expect(parsePsOutput(stdout)).toEqual([
      { pid: 27978, ppid: 1, command: "/Applications/Praxia.app/Contents/Resources/ollama/darwin-arm64/ollama serve" },
      { pid: 12413, ppid: 12374, command: "/Applications/Praxia.app/Contents/Frameworks/Praxia Helper (Renderer).app/Contents/MacOS/Praxia Helper (Renderer) --type=renderer" },
      { pid: 501, ppid: 1, command: "/opt/homebrew/bin/ollama serve" },
    ]);
  });

  it("ignore les lignes vides ou non parsables", () => {
    expect(parsePsOutput("\n   \nligne sans nombres\n")).toEqual([]);
  });
});

describe("reapOrphanedEmbeddedOllama", () => {
  it("tue (SIGKILL) un `ollama serve` embarqué orphelin (PPID 1, binaire de l'app)", async () => {
    const kills: Array<[number, string]> = [];
    const killed = await reapOrphanedEmbeddedOllama(EMBEDDED_OLLAMA, {
      listProcesses: async () => [{ pid: 27978, ppid: 1, command: `${EMBEDDED_OLLAMA} serve` }],
      kill: (pid, signal) => {
        kills.push([pid, signal]);
      },
    });
    expect(killed).toEqual([27978]);
    expect(kills).toEqual([[27978, "SIGKILL"]]);
  });

  it("ne touche JAMAIS un Ollama système/externe (chemin différent), même orphelin", async () => {
    const kills: number[] = [];
    const killed = await reapOrphanedEmbeddedOllama(EMBEDDED_OLLAMA, {
      listProcesses: async () => [
        { pid: 501, ppid: 1, command: "/opt/homebrew/bin/ollama serve" },
        { pid: 777, ppid: 1, command: "/usr/local/bin/ollama serve" },
      ],
      kill: (pid) => {
        kills.push(pid);
      },
    });
    expect(killed).toEqual([]);
    expect(kills).toEqual([]);
  });

  it("ne tue PAS un enfant embarqué encore rattaché à un parent vivant (PPID ≠ 1)", async () => {
    const kills: number[] = [];
    const killed = await reapOrphanedEmbeddedOllama(EMBEDDED_OLLAMA, {
      listProcesses: async () => [{ pid: 20576, ppid: 20549, command: `${EMBEDDED_OLLAMA} serve` }],
      kill: (pid) => {
        kills.push(pid);
      },
    });
    expect(killed).toEqual([]);
    expect(kills).toEqual([]);
  });

  it("ne tue pas un process embarqué qui n'est pas un `serve`", async () => {
    const kills: number[] = [];
    const killed = await reapOrphanedEmbeddedOllama(EMBEDDED_OLLAMA, {
      listProcesses: async () => [{ pid: 30000, ppid: 1, command: `${EMBEDDED_OLLAMA} --version` }],
      kill: (pid) => {
        kills.push(pid);
      },
    });
    expect(killed).toEqual([]);
    expect(kills).toEqual([]);
  });

  it("ne se tue jamais lui-même (process.pid exclu)", async () => {
    const kills: number[] = [];
    await reapOrphanedEmbeddedOllama(EMBEDDED_OLLAMA, {
      listProcesses: async () => [{ pid: process.pid, ppid: 1, command: `${EMBEDDED_OLLAMA} serve` }],
      kill: (pid) => {
        kills.push(pid);
      },
    });
    expect(kills).toEqual([]);
  });

  it("tue plusieurs orphelins et renvoie tous leurs PID", async () => {
    const kills: number[] = [];
    const killed = await reapOrphanedEmbeddedOllama(EMBEDDED_OLLAMA, {
      listProcesses: async () => [
        { pid: 27978, ppid: 1, command: `${EMBEDDED_OLLAMA} serve` },
        { pid: 71133, ppid: 1, command: `${EMBEDDED_OLLAMA} serve` },
        { pid: 76231, ppid: 1, command: `${EMBEDDED_OLLAMA} serve` },
      ],
      kill: (pid) => {
        kills.push(pid);
      },
    });
    expect(killed).toEqual([27978, 71133, 76231]);
    expect(kills).toEqual([27978, 71133, 76231]);
  });

  it("continue si kill lève pour un PID (déjà mort) et n'inclut pas ce PID", async () => {
    const killed = await reapOrphanedEmbeddedOllama(EMBEDDED_OLLAMA, {
      listProcesses: async () => [
        { pid: 100, ppid: 1, command: `${EMBEDDED_OLLAMA} serve` },
        { pid: 200, ppid: 1, command: `${EMBEDDED_OLLAMA} serve` },
      ],
      kill: (pid) => {
        if (pid === 100) throw new Error("ESRCH");
      },
    });
    expect(killed).toEqual([200]);
  });

  it("ne lève jamais et renvoie [] si la liste des process échoue (boot-safe)", async () => {
    const killed = await reapOrphanedEmbeddedOllama(EMBEDDED_OLLAMA, {
      listProcesses: async () => {
        throw new Error("ps introuvable");
      },
      kill: () => {
        throw new Error("ne doit pas être appelé");
      },
    });
    expect(killed).toEqual([]);
  });
});
