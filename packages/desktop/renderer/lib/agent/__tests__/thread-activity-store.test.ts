import { describe, it, expect, beforeEach } from "vitest";
import { useAgentThreadActivity } from "../thread-activity-store";

beforeEach(() => {
  useAgentThreadActivity.setState({
    backgroundRunningIds: [],
    unreadCompletionIds: [],
  });
});

describe("useAgentThreadActivity", () => {
  it("signale une réponse terminée en arrière-plan", () => {
    useAgentThreadActivity.getState().markBackgroundRunning("A");
    useAgentThreadActivity.getState().markBackgroundIdle("A", true);
    expect(useAgentThreadActivity.getState().unreadCompletionIds).toContain("A");
    expect(useAgentThreadActivity.getState().backgroundRunningIds).not.toContain("A");
  });

  it("efface la pastille quand le fil est rouvert", () => {
    useAgentThreadActivity.getState().markBackgroundIdle("A", true);
    useAgentThreadActivity.getState().clearUnread("A");
    expect(useAgentThreadActivity.getState().unreadCompletionIds).not.toContain("A");
  });
});
