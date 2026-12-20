import type { ToolSet } from "ai";

/** Erreur levée quand « Arrêter » coupe un outil en cours (même nom que celle de `fetch`). */
function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  const err = new Error("Outil arrêté par l'utilisateur.");
  err.name = "AbortError";
  return err;
}

/** Lève si l'arrêt est déjà demandé (à appeler avant chaque point d'attente d'un outil). */
export function throwIfStopped(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError(signal);
}

/**
 * Attend `work` mais rend la main dès l'arrêt. Le travail sous-jacent qui ne reçoit pas le signal (appel d'un
 * paquet compilé) peut finir en arrière-plan : son résultat est ignoré, rien n'est plus envoyé au modèle.
 */
export function abortable<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) return Promise.reject(abortError(signal));
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(abortError(signal));
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

/** Issue d'une écriture lancée pendant le tour, rapportée à « Arrêter » (l'app l'affiche sous la carte de l'action). */
export type ActionOutcome = "succeeded" | "failed" | "running";

export interface ActionReport {
  toolCallId: string;
  toolName: string;
  outcome: ActionOutcome;
}

/**
 * Suivi des actions du tour qui ne doivent pas être lâchées en silence :
 * - écritures validées (`trackWrite`) : leur issue réelle est rapportée à « Arrêter » ;
 * - appels d'outils externes (`trackExternal`, serveurs MCP qui peuvent écrire sans le déclarer) : le tour rend la main
 *   à l'arrêt, mais l'audit attend la fin de leur appel.
 */
export class ActionTracker {
  private readonly writes: Array<{ toolCallId: string; toolName: string; outcome: ActionOutcome; run: Promise<unknown> }> = [];
  private readonly external = new Set<Promise<unknown>>();

  trackWrite(toolCallId: string, toolName: string, run: Promise<unknown>): void {
    const entry = { toolCallId, toolName, outcome: "running" as ActionOutcome, run };
    this.writes.push(entry);
    run.then(
      () => {
        entry.outcome = "succeeded";
      },
      () => {
        entry.outcome = "failed";
      },
    );
  }

  trackExternal(run: Promise<unknown>): void {
    this.external.add(run);
    const forget = (): void => {
      this.external.delete(run);
    };
    run.then(forget, forget);
  }

  /** Attend les écritures lancées (au plus `ms`) et rend l'issue de chacune ; une écriture plus longue reste « running ». */
  async settleWrites(ms: number): Promise<ActionReport[]> {
    await waitAtMost(Promise.allSettled(this.writes.map((w) => w.run)), ms);
    // Laisse passer les rappels `then` posés par trackWrite.
    await Promise.resolve();
    return this.writes.map(({ toolCallId, toolName, outcome }) => ({ toolCallId, toolName, outcome }));
  }

  /** Avant l'audit : écritures et appels externes terminés (au plus `ms`). */
  async settleAll(ms: number): Promise<void> {
    await waitAtMost(Promise.allSettled([...this.writes.map((w) => w.run), ...this.external]), ms);
  }

  static succeeded(report: readonly ActionReport[]): number {
    return report.filter((r) => r.outcome === "succeeded").length;
  }
}

async function waitAtMost(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
}

type ToolOptions = { abortSignal?: AbortSignal; toolCallId?: string };

/**
 * Chaque outil du tour rend la main dès « Arrêter » (signal `abortSignal` passé par le SDK à `execute`) : un outil
 * long (recherche approfondie, recherche web, bibliothèque juridique, serveur MCP) ne retient plus le tour.
 *
 * `finishFirst` (outils d'écriture validés par l'avocat) : une écriture PAS ENCORE commencée à l'arrêt n'est jamais
 * lancée (le SDK exécute un outil approuvé sans regarder le signal) ; une écriture déjà lancée n'est pas lâchée en
 * cours de route, elle va au bout et son issue est suivie (`tracker`). `external` : appels suivis pour l'audit.
 */
export function stopToolsOnAbort(
  tools: ToolSet,
  options: { finishFirst?: ReadonlySet<string>; external?: ReadonlySet<string>; tracker?: ActionTracker } = {},
): ToolSet {
  const out: ToolSet = {};
  for (const [name, t] of Object.entries(tools)) {
    const exec = (t as { execute?: (input: unknown, options: ToolOptions) => unknown }).execute;
    if (typeof exec !== "function") {
      out[name] = t;
      continue;
    }
    const tracker = options.tracker;
    if (options.finishFirst?.has(name)) {
      out[name] = {
        ...t,
        execute: (input: unknown, opts: ToolOptions) => {
          // Arrêt déjà demandé : refus (promesse rejetée), l'écriture ne part pas.
          if (opts?.abortSignal?.aborted) return abortable(Promise.resolve(), opts.abortSignal);
          const run = Promise.resolve(exec.call(t, input, opts));
          tracker?.trackWrite(opts?.toolCallId ?? "", name, run);
          return run;
        },
      } as typeof t;
      continue;
    }
    const external = options.external?.has(name) === true;
    out[name] = {
      ...t,
      execute: (input: unknown, opts: ToolOptions) => {
        const run = Promise.resolve(exec.call(t, input, opts));
        if (external) tracker?.trackExternal(run);
        return abortable(run, opts?.abortSignal);
      },
    } as typeof t;
  }
  return out;
}
