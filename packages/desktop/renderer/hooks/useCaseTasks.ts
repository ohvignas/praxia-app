import { useCallback, useEffect, useState } from "react";
import {
  listTasks,
  createTask,
  setTaskDone,
  deleteTask,
  type TaskSummary,
} from "@/lib/api/caseTasks";

export interface UseCaseTasksResult {
  tasks: TaskSummary[];
  loading: boolean;
  error: Error | null;
  add: (title: string) => Promise<void>;
  toggle: (taskId: string, done: boolean) => Promise<void>;
  remove: (taskId: string) => Promise<void>;
}

export function useCaseTasks(caseId: string | undefined): UseCaseTasksResult {
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!caseId) {
      setTasks([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    listTasks(caseId)
      .then((res) => {
        if (cancelled) return;
        setTasks(res.data);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err : new Error(String(err)));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [caseId]);

  const add = useCallback(
    async (title: string) => {
      if (!caseId) return;
      const task = await createTask(caseId, title);
      setTasks((prev) => [...prev, task]);
    },
    [caseId],
  );

  const toggle = useCallback(
    async (taskId: string, done: boolean) => {
      if (!caseId) return;
      const updated = await setTaskDone(caseId, taskId, done);
      setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
    },
    [caseId],
  );

  const remove = useCallback(
    async (taskId: string) => {
      if (!caseId) return;
      await deleteTask(caseId, taskId);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    },
    [caseId],
  );

  return { tasks, loading, error, add, toggle, remove };
}
