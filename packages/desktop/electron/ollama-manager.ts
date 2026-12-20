// OllamaManager — gère le cycle de vie du process `ollama serve` embarqué.
//
// Responsabilités :
//   - start()        : spawn le binaire en arrière-plan, OLLAMA_HOST=127.0.0.1 (jamais 0.0.0.0)
//   - healthcheck()  : GET http://{host}:{port}/api/version → bool
//   - stop()         : SIGTERM gracieux puis cleanup
//   - getStatus()    : "idle" | "running" | "stopped" | "crashed"
//
// Les dépendances (spawn, fetch) sont injectables dans le constructeur pour permettre
// des tests unitaires sans binaire réel ni vrai serveur HTTP.
import {
  type ChildProcess,
  type SpawnOptions,
  execFile,
  spawn as nodeSpawn,
} from "node:child_process";

export type OllamaStatus = "idle" | "running" | "stopped" | "crashed";

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcess;

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface OllamaManagerOptions {
  binaryPath: string;
  homeDir?: string;
  modelsDir?: string;
  host?: string;
  port?: number;
  contextLength?: number;
  spawn?: SpawnFn;
  fetch?: FetchFn;
  healthcheckTimeoutMs?: number;
  stopTimeoutMs?: number;
  forceStopTimeoutMs?: number;
}

export class OllamaManager {
  private readonly binaryPath: string;
  private readonly homeDir: string | undefined;
  private readonly modelsDir: string | undefined;
  private readonly host: string;
  private readonly port: number;
  private readonly contextLength: number;
  private readonly spawnFn: SpawnFn;
  private readonly fetchFn: FetchFn;
  private readonly healthcheckTimeoutMs: number;
  private readonly stopTimeoutMs: number;
  private readonly forceStopTimeoutMs: number;

  private child: ChildProcess | null = null;
  private status: OllamaStatus = "idle";

  constructor(options: OllamaManagerOptions) {
    this.binaryPath = options.binaryPath;
    this.homeDir = options.homeDir;
    this.modelsDir = options.modelsDir;
    this.contextLength = options.contextLength ?? 8192;
    this.host = options.host ?? "127.0.0.1";
    if (this.host !== "127.0.0.1") {
      throw new Error("Ollama must bind to 127.0.0.1");
    }
    this.port = options.port ?? 11434;
    this.spawnFn = options.spawn ?? (nodeSpawn);
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
    this.healthcheckTimeoutMs = options.healthcheckTimeoutMs ?? 2000;
    this.stopTimeoutMs = options.stopTimeoutMs ?? 5000;
    this.forceStopTimeoutMs = options.forceStopTimeoutMs ?? 1000;
  }

  async start(): Promise<void> {
    if (this.child !== null) return; // idempotent

    // Force le bind localhost. Ne JAMAIS laisser 0.0.0.0 ou une valeur vide
    // qui ouvrirait l'API Ollama au réseau de la machine.
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...(this.homeDir ? { HOME: this.homeDir } : {}),
      OLLAMA_HOST: `${this.host}:${this.port}`,
      OLLAMA_MODELS: this.modelsDir,
      OLLAMA_NO_CLOUD: "1",
      // Par défaut Ollama ne sert qu'UNE requête à la fois : les embeddings
      // concurrents du pipeline d'ingestion se re-sérialisaient côté serveur.
      // 2 = parallélisme réel sans doubler la pression mémoire des gros modèles.
      OLLAMA_NUM_PARALLEL: "2",
      // ── Réglages MÉMOIRE/PERF pour des Mac modestes ───────────────────────
      // Flash Attention (Metal/Apple Silicon) : attention sans matérialiser la
      // matrice complète → moins de RAM pour le cache KV + génération plus
      // rapide. Pré-requis du cache KV quantifié ci-dessous.
      OLLAMA_FLASH_ATTENTION: "1",
      // Cache KV quantifié q8_0 : ~2× moins de RAM pour le contexte (le cache KV
      // grossit avec la longueur de conversation), perte de qualité négligeable.
      OLLAMA_KV_CACHE_TYPE: "q8_0",
      // Plafond de modèles résidents : Praxia charge le modèle de chat ET le
      // modèle d'embeddings (bge-m3). Sans plafond, Ollama peut en garder
      // davantage en RAM (défaut = 3×parallel) → pic mémoire sur petite config.
      // 2 = chat + embeddings coexistent, jamais plus.
      OLLAMA_MAX_LOADED_MODELS: "2",
      // Décharge un modèle de la RAM 2 min après sa dernière requête (défaut
      // Ollama : 5 min ; l'endpoint /v1 de l'agent n'envoie pas keep_alive).
      // Sur un Mac 16 Go, un modèle resté chargé faisait ramer toute la machine.
      OLLAMA_KEEP_ALIVE: "2m",
      // Contexte EXPLICITE : l'auto-sizing d'Ollama (4k/32k/256k selon VRAM)
      // retombe à 4k sur un Mac 16 Go — or le prompt système de l'agent + les
      // définitions d'outils + un résultat RAG bibliothèque dépassent largement
      // 4k tokens → troncature silencieuse et flux agent mort sur les vraies
      // questions de droit. L'endpoint OpenAI-compatible (/v1) utilisé par
      // l'agent ne transporte pas num_ctx : cette env est le SEUL levier.
      // Coût mémoire maîtrisé par flash attention + KV q8_0 ci-dessus
      // (~0,5 Go/8k tokens pour un 4B).
      // Contexte adaptatif calculé par performance-advisor (table RAM), défaut 8192.
      OLLAMA_CONTEXT_LENGTH: String(this.contextLength),
    };

    const child = this.spawnFn(this.binaryPath, ["serve"], {
      env,
      stdio: ["ignore", "ignore", "ignore"],
      detached: false,
    });

    child.on("error", () => {
      if (this.status === "running") {
        this.status = "crashed";
      }
      this.child = null;
    });

    child.on("exit", (code) => {
      // Si on n'a pas explicitement stoppé, c'est un crash.
      if (this.status === "running") {
        this.status = "crashed";
      }
      this.child = null;
      void code;
    });

    this.child = child;
    this.status = "running";
  }

  async healthcheck(): Promise<boolean> {
    const url = `http://${this.host}:${this.port}/api/version`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.healthcheckTimeoutMs);
    try {
      const res = await this.fetchFn(url, { signal: controller.signal });
      return res.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async stop(): Promise<void> {
    if (this.child === null) {
      this.status = "stopped";
      return;
    }
    const child = this.child;
    this.status = "stopped";
    this.child = null;
    if (await this.killAndWait(child, "SIGTERM", this.stopTimeoutMs)) return;
    if (await this.killAndWait(child, "SIGKILL", this.forceStopTimeoutMs)) return;
    this.status = "crashed";
    throw new Error("Ollama process did not exit after SIGTERM/SIGKILL");
  }

  getStatus(): OllamaStatus {
    return this.status;
  }

  private async killAndWait(
    child: ChildProcess,
    signal: NodeJS.Signals,
    timeoutMs: number,
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (exited: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(exited);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      timer.unref?.();
      child.once("exit", () => finish(true));
      try {
        child.kill(signal);
      } catch {
        finish(true);
      }
    });
  }
}

// ── Reaper d'Ollama embarqués ORPHELINS ─────────────────────────────────────
// Quand l'app crashe / est SIGKILL / force-quit, le handler `before-quit`
// (qui appelle `stop()`) ne s'exécute pas et le `ollama serve` enfant survit,
// reparenté à launchd (PPID 1). Run après run ces orphelins s'empilent et
// finissent par occuper les 4 ports candidats (11434-11437) → le démarrage de
// l'Ollama embarqué échoue avec « Aucun port local disponible ».
//
// Un SIGKILL du parent ne peut, par définition, exécuter aucun cleanup : ce
// balayage au boot est donc le SEUL rattrapage fiable. On le veut chirurgical —
// ne JAMAIS toucher un Ollama système/externe de l'utilisateur (chemin binaire
// différent) ni un enfant encore rattaché à un parent vivant.

export interface OllamaProcInfo {
  pid: number;
  ppid: number;
  /** Ligne de commande complète (binaire + args), telle que rapportée par `ps`. */
  command: string;
}

/** Parse la sortie de `ps -axo pid=,ppid=,args=` (1 process/ligne, sans en-tête). */
export function parsePsOutput(stdout: string): OllamaProcInfo[] {
  const rows: OllamaProcInfo[] = [];
  for (const line of stdout.split("\n")) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
    if (match === null) continue;
    const [, pidStr, ppidStr, command] = match;
    if (pidStr === undefined || ppidStr === undefined || command === undefined) continue;
    rows.push({ pid: Number(pidStr), ppid: Number(ppidStr), command });
  }
  return rows;
}

export interface ReapDeps {
  /** Liste les process de la machine. Défaut : `ps -axo pid=,ppid=,args=`. */
  listProcesses?: () => Promise<OllamaProcInfo[]>;
  /** Envoie un signal à un PID. Défaut : `process.kill`. */
  kill?: (pid: number, signal: NodeJS.Signals) => void;
}

const defaultListProcesses = (): Promise<OllamaProcInfo[]> =>
  new Promise((resolve) => {
    execFile(
      "ps",
      ["-axo", "pid=,ppid=,args="],
      { maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        // Boot-safe : tout échec (`ps` absent, p.ex. hors macOS/Linux) → aucun reaping.
        resolve(err ? [] : parsePsOutput(stdout));
      },
    );
  });

/**
 * Tue (SIGKILL) les `ollama serve` ORPHELINS issus du binaire embarqué fourni —
 * ceux dont le parent est mort (reparentés à launchd, PPID 1). Ne touche jamais
 * un Ollama système/externe (chemin différent) ni un enfant encore rattaché à un
 * parent vivant (PPID ≠ 1), ni le process courant. Idempotent et boot-safe : ne
 * lève jamais. Renvoie les PID effectivement signalés.
 */
export async function reapOrphanedEmbeddedOllama(
  binaryPath: string,
  deps: ReapDeps = {},
): Promise<number[]> {
  const listProcesses = deps.listProcesses ?? defaultListProcesses;
  const kill =
    deps.kill ??
    ((pid: number, signal: NodeJS.Signals) => {
      process.kill(pid, signal);
    });

  let procs: OllamaProcInfo[];
  try {
    procs = await listProcesses();
  } catch {
    return [];
  }

  const ownPid = process.pid;
  const killed: number[] = [];
  for (const proc of procs) {
    if (proc.pid === ownPid) continue; // jamais soi-même
    if (proc.ppid !== 1) continue; // orphelin uniquement (reparenté à launchd)
    if (!proc.command.includes(binaryPath)) continue; // binaire embarqué de CETTE app
    if (!/\bserve\b/.test(proc.command)) continue; // bien un `ollama serve`
    try {
      kill(proc.pid, "SIGKILL");
      killed.push(proc.pid);
    } catch {
      // Déjà mort (ESRCH) / droits insuffisants → on ignore et on continue.
    }
  }
  return killed;
}
