import type { ToolSet } from "ai";
import { describe, expect, it, vi } from "vitest";

import { ActionTracker, stopToolsOnAbort } from "../../../src/api/v1/praxia/agent/tool-abort";

/**
 * Écritures validées (création d'affaire, de document, envoi) et « Arrêter ». Le SDK (`ai` 6.0.196) exécute un outil
 * approuvé au début de `streamText` sans regarder `abortSignal` : la garde est dans l'enveloppe.
 */
type Exec = (input: unknown, opts: { abortSignal?: AbortSignal; toolCallId: string }) => Promise<unknown>;
const toolsOf = (execute: Exec): ToolSet => ({ creer_dossier: { execute } }) as unknown as ToolSet;
const run = (tools: ToolSet, opts: { abortSignal?: AbortSignal; toolCallId: string }) =>
  (tools.creer_dossier as unknown as { execute: Exec }).execute({ title: "Dupont c/ Martin" }, opts);

describe("écriture validée et « Arrêter »", () => {
  it("arrêt déjà demandé : l'écriture n'est jamais lancée", async () => {
    const execute = vi.fn<Exec>(() => Promise.resolve({ ok: true }));
    const tracker = new ActionTracker();
    const tools = stopToolsOnAbort(toolsOf(execute), { finishFirst: new Set(["creer_dossier"]), tracker });
    const controller = new AbortController();
    controller.abort();

    await expect(run(tools, { abortSignal: controller.signal, toolCallId: "w1" })).rejects.toMatchObject({ name: "AbortError" });
    expect(execute).not.toHaveBeenCalled();
    await expect(tracker.settleWrites(50)).resolves.toEqual([]);
  });

  it("écriture lancée puis arrêt : elle va au bout, son issue réelle est rapportée (réussie / échouée / encore en cours)", async () => {
    const tracker = new ActionTracker();
    const controller = new AbortController();
    const outcomes: Record<string, "ok" | "boom" | "slow"> = { w1: "ok", w2: "boom", w3: "slow" };
    const execute = vi.fn<Exec>(
      (_input, opts) =>
        new Promise((resolve, reject) => {
          const kind = outcomes[opts.toolCallId];
          if (kind === "slow") return; // ne finit jamais dans le délai
          setTimeout(() => (kind === "ok" ? resolve({ id: "x" }) : reject(new Error("échec de l'écriture"))), 20);
        }),
    );
    const tools = stopToolsOnAbort(toolsOf(execute), { finishFirst: new Set(["creer_dossier"]), tracker });

    const calls = ["w1", "w2", "w3"].map((id) => run(tools, { abortSignal: controller.signal, toolCallId: id }));
    controller.abort();
    await expect(calls[0]).resolves.toEqual({ id: "x" });
    await expect(calls[1]).rejects.toThrow("échec de l'écriture");

    const report = await tracker.settleWrites(100);
    expect(report).toEqual([
      { toolCallId: "w1", toolName: "creer_dossier", outcome: "succeeded" },
      { toolCallId: "w2", toolName: "creer_dossier", outcome: "failed" },
      { toolCallId: "w3", toolName: "creer_dossier", outcome: "running" },
    ]);
    expect(ActionTracker.succeeded(report)).toBe(1);
  });

  it("outil externe (MCP, peut écrire sans le déclarer) : rend la main à l'arrêt, mais l'audit attend la fin de son appel", async () => {
    const tracker = new ActionTracker();
    const controller = new AbortController();
    let finished = false;
    const execute = vi.fn<Exec>(() => new Promise((resolve) => setTimeout(() => ((finished = true), resolve("fait")), 60)));
    const tools = stopToolsOnAbort({ outil_mcp: { execute } } as unknown as ToolSet, { external: new Set(["outil_mcp"]), tracker });

    const call = (tools.outil_mcp as unknown as { execute: Exec }).execute({}, { abortSignal: controller.signal, toolCallId: "m1" });
    controller.abort();
    await expect(call).rejects.toMatchObject({ name: "AbortError" });
    expect(finished).toBe(false);
    await tracker.settleAll(1000);
    expect(finished).toBe(true);
  });
});
