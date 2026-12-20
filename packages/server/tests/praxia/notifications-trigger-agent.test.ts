import { describe, it, expect } from "vitest";
import { makeMemoryNotificationStore } from "./_fixtures.js";
import { emitAgentResultNotification } from "../../src/api/v1/praxia/agents/handlers.js";

describe("agent_result notification trigger", () => {
  it("creates an info notification on success, pointing to #/team", () => {
    const notifications = makeMemoryNotificationStore("cab-1");
    emitAgentResultNotification(notifications, { cabinet_id: "cab-1", runId: "run-1", status: "success" });
    const list = notifications.list({ cabinet_id: "cab-1" });
    expect(list).toHaveLength(1);
    expect(list[0]?.type).toBe("agent_result");
    expect(list[0]?.severity).toBe("info");
    expect(list[0]?.action_url).toBe("#/team");
  });

  it("creates a warning notification on error", () => {
    const notifications = makeMemoryNotificationStore("cab-1");
    emitAgentResultNotification(notifications, { cabinet_id: "cab-1", runId: "run-2", status: "error" });
    expect(notifications.list({ cabinet_id: "cab-1" })[0]?.severity).toBe("warning");
  });

  it("is a no-op (no throw) when the store is null/undefined", () => {
    expect(() => emitAgentResultNotification(null, { cabinet_id: "cab-1", runId: "r", status: "success" })).not.toThrow();
    expect(() => emitAgentResultNotification(undefined, { cabinet_id: "cab-1", runId: "r", status: "success" })).not.toThrow();
  });
});
