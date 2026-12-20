import { describe, it, expect, vi } from "vitest";
import type { ToolSet } from "ai";

import { FORCED_PIECE_SEARCH_TOOL, runForcedPieceSearch } from "../../../src/api/v1/praxia/agent/forced-piece-search";

const QUESTION = "Quelle est la date de l'audience ?";

function toolsWith(execute: (input: unknown, options: unknown) => unknown): ToolSet {
  return { [FORCED_PIECE_SEARCH_TOOL]: { description: "pièces", inputSchema: {}, execute } } as unknown as ToolSet;
}

describe("runForcedPieceSearch (#546)", () => {
  it("exécute l'outil une fois avec la question comme requête", async () => {
    const hit = { sourceLabel: "convocation-cph.txt", snippet: "audience du mardi 19 janvier 2027", pageRange: undefined };
    const execute = vi.fn().mockResolvedValue([hit]);

    const messages = await runForcedPieceSearch({ tools: toolsWith(execute), question: QUESTION });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0]?.[0]).toEqual({ query: QUESTION, limit: 5 });
    expect(messages).toHaveLength(2);
    const [call, result] = messages;
    expect(call?.role).toBe("assistant");
    expect(result?.role).toBe("tool");
    const callPart = (call?.content as Array<{ type: string; toolCallId: string; toolName: string; input: unknown }>)[0];
    const resultPart = (result?.content as Array<{ type: string; toolCallId: string; output: { type: string; value: unknown } }>)[0];
    expect(callPart?.type).toBe("tool-call");
    expect(callPart?.toolName).toBe(FORCED_PIECE_SEARCH_TOOL);
    expect(callPart?.input).toEqual({ query: QUESTION, limit: 5 });
    expect(resultPart?.type).toBe("tool-result");
    expect(resultPart?.toolCallId).toBe(callPart?.toolCallId);
    // Mistral refuse (400) tout tool_call_id hors de ce format.
    expect(callPart?.toolCallId).toMatch(/^[a-zA-Z0-9]{9}$/);
    expect(resultPart?.output.type).toBe("json");
    expect(JSON.stringify(resultPart?.output.value)).toContain("19 janvier 2027");
    // Les options exigées par le SDK sont passées à l'outil.
    expect((execute.mock.calls[0]?.[1] as { toolCallId: string }).toolCallId).toBe(callPart?.toolCallId);
  });

  it("sans l'outil, rend un tableau vide", async () => {
    expect(await runForcedPieceSearch({ tools: {}, question: QUESTION })).toEqual([]);
  });

  it("si l'outil lève une erreur, rend un tableau vide sans lever", async () => {
    const execute = vi.fn().mockRejectedValue(new Error("index indisponible"));
    await expect(runForcedPieceSearch({ tools: toolsWith(execute), question: QUESTION })).resolves.toEqual([]);
  });
});
