import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useCaseTasks } from "../useCaseTasks";
import * as caseTasks from "@/lib/api/caseTasks";
import type { TaskSummary } from "@/lib/api/caseTasks";

afterEach(() => {
  vi.restoreAllMocks();
});

const task1: TaskSummary = {
  id: "t1",
  cabinet_id: "cab1",
  case_id: "c1",
  title: "Préparer les conclusions",
  done: false,
  created_at: "2026-01-01T00:00:00Z",
};

describe("useCaseTasks", () => {
  it("loads tasks on mount", async () => {
    vi.spyOn(caseTasks, "listTasks").mockResolvedValue({ data: [task1] });

    const { result } = renderHook(() => useCaseTasks("c1"));
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.tasks).toHaveLength(1);
    expect(result.current.tasks[0]?.title).toBe("Préparer les conclusions");
    expect(result.current.error).toBeNull();
  });

  it("returns empty tasks when caseId is undefined", async () => {
    const { result } = renderHook(() => useCaseTasks(undefined));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.tasks).toHaveLength(0);
  });

  it("add: appends task to list", async () => {
    vi.spyOn(caseTasks, "listTasks").mockResolvedValue({ data: [] });
    const newTask: TaskSummary = { ...task1, id: "t2", title: "Nouvelle tâche" };
    vi.spyOn(caseTasks, "createTask").mockResolvedValue(newTask);

    const { result } = renderHook(() => useCaseTasks("c1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(() => result.current.add("Nouvelle tâche"));

    expect(result.current.tasks).toHaveLength(1);
    expect(result.current.tasks[0]?.title).toBe("Nouvelle tâche");
  });

  it("toggle: updates done state", async () => {
    vi.spyOn(caseTasks, "listTasks").mockResolvedValue({ data: [task1] });
    const updated: TaskSummary = { ...task1, done: true };
    vi.spyOn(caseTasks, "setTaskDone").mockResolvedValue(updated);

    const { result } = renderHook(() => useCaseTasks("c1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(() => result.current.toggle("t1", true));
    expect(result.current.tasks[0]?.done).toBe(true);
  });

  it("remove: deletes task from list", async () => {
    vi.spyOn(caseTasks, "listTasks").mockResolvedValue({ data: [task1] });
    vi.spyOn(caseTasks, "deleteTask").mockResolvedValue(undefined);

    const { result } = renderHook(() => useCaseTasks("c1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(() => result.current.remove("t1"));
    expect(result.current.tasks).toHaveLength(0);
  });
});
