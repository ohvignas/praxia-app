import { create } from "zustand";

interface AgentThreadActivityState {
  /** Génération en cours sur un fil non affiché. */
  backgroundRunningIds: string[];
  /** Réponse terminée en arrière-plan (pastille jusqu'à ouverture du fil). */
  unreadCompletionIds: string[];
  markBackgroundRunning: (threadId: string) => void;
  markBackgroundIdle: (threadId: string, notify: boolean) => void;
  clearUnread: (threadId: string) => void;
}

function addId(list: string[], id: string): string[] {
  return list.includes(id) ? list : [...list, id];
}

function removeId(list: string[], id: string): string[] {
  return list.filter((x) => x !== id);
}

export const useAgentThreadActivity = create<AgentThreadActivityState>((set) => ({
  backgroundRunningIds: [],
  unreadCompletionIds: [],
  markBackgroundRunning: (threadId) =>
    set((s) => ({
      backgroundRunningIds: addId(s.backgroundRunningIds, threadId),
      unreadCompletionIds: removeId(s.unreadCompletionIds, threadId),
    })),
  markBackgroundIdle: (threadId, notify) =>
    set((s) => ({
      backgroundRunningIds: removeId(s.backgroundRunningIds, threadId),
      unreadCompletionIds: notify
        ? addId(s.unreadCompletionIds, threadId)
        : removeId(s.unreadCompletionIds, threadId),
    })),
  clearUnread: (threadId) =>
    set((s) => ({
      backgroundRunningIds: removeId(s.backgroundRunningIds, threadId),
      unreadCompletionIds: removeId(s.unreadCompletionIds, threadId),
    })),
}));

export function isThreadRunningInBackground(threadId: string): boolean {
  return useAgentThreadActivity.getState().backgroundRunningIds.includes(threadId);
}

export function hasUnreadThreadCompletion(threadId: string): boolean {
  return useAgentThreadActivity.getState().unreadCompletionIds.includes(threadId);
}
