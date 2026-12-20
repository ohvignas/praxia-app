import type { AgentSlotRect } from "./agent-shell-store";

export function measureAgentSlotRect(slot: HTMLElement, container: HTMLElement): AgentSlotRect {
  const containerRect = container.getBoundingClientRect();
  const rect = slot.getBoundingClientRect();
  return {
    top: rect.top - containerRect.top + container.scrollTop,
    left: rect.left - containerRect.left + container.scrollLeft,
    width: rect.width,
    height: rect.height,
  };
}
