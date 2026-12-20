import { describe, it, expect, vi } from "vitest";
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { createCitationSources, guardTools } from "../../../src/api/v1/praxia/agent/citation-sources";
import { c, runStream } from "./citation-stream-helpers";

/** N4 : `title` (creer_document, creer_dossier) fait partie des arguments masqués. */
const RAW = /9999|37 ?%/;

describe("N4 : title masqué", () => {
  it("carte de validation : tool-input-available creer_document { title } masqué", async () => {
    const out = await runStream([
      c({ type: "tool-input-available", toolCallId: "t1", toolName: "creer_document", input: { title: "Art. L. 9999-1 : 37 %", body: "ok" } }),
      c({ type: "finish" }),
    ]);
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });

  it("creer_dossier { title: « Dupont – 37 % art. L. 9999-1 » } masqué", async () => {
    const out = await runStream([
      c({ type: "tool-input-available", toolCallId: "t2", toolName: "creer_dossier", input: { title: "Dupont – 37 % art. L. 9999-1" } }),
      c({ type: "finish" }),
    ]);
    expect(JSON.stringify(out)).not.toMatch(RAW);
  });

  it("exécution : l'outil reçoit un title masqué", async () => {
    const spy = vi.fn((_: { title: string }) => ({ ok: true }));
    const tools = {
      creer_dossier: tool({ description: "w", inputSchema: z.object({ title: z.string() }), needsApproval: true, execute: (a) => spy(a) }),
    } satisfies ToolSet;
    const guarded = guardTools(tools, createCitationSources("")) as Record<string, { execute: (i: unknown, o: unknown) => Promise<unknown> }>;
    await guarded.creer_dossier!.execute({ title: "Dupont – 37 % art. L. 9999-1" }, {});
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(RAW);
  });
});
