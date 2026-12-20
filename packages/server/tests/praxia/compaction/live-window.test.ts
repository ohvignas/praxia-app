import { describe, it, expect } from "vitest";
import type { ModelMessage } from "ai";
import { selectLiveModelMessages } from "../../../src/api/v1/praxia/agent/compaction/live-window.js";

const user = (text: string): ModelMessage => ({ role: "user", content: text });
const assistantText = (text: string): ModelMessage => ({ role: "assistant", content: text });
const assistantToolCall = (id: string): ModelMessage => ({
  role: "assistant",
  content: [{ type: "tool-call", toolCallId: id, toolName: "consulter_affaire", input: {} }],
});
const toolResult = (id: string): ModelMessage => ({
  role: "tool",
  content: [
    {
      type: "tool-result",
      toolCallId: id,
      toolName: "consulter_affaire",
      output: { type: "json", value: { ok: true } },
    },
  ],
});

describe("selectLiveModelMessages", () => {
  it("ne commence jamais la fenêtre vive sur un message tool", () => {
    const msgs = [user("q1"), assistantToolCall("c1"), toolResult("c1"), assistantText("r1"), user("q2")];
    const live = selectLiveModelMessages(msgs, 3); // coupe naïve = [tool, assistant, user]
    expect(live[0]!.role).toBe("assistant");
    expect(live).toHaveLength(4);
    expect(live.find((m) => m.role === "tool")!.content).toBeInstanceOf(Array);
  });

  it("renvoie les liveCount derniers messages quand la coupe est propre", () => {
    const msgs = [user("q1"), assistantText("r1"), user("q2")];
    expect(selectLiveModelMessages(msgs, 2)).toEqual([msgs[1], msgs[2]]);
  });

  it("liveCount >= longueur -> tout", () => {
    const msgs = [user("q1"), assistantText("r1")];
    expect(selectLiveModelMessages(msgs, 10)).toEqual(msgs);
  });
});
