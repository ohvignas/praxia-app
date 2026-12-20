import { useEffect, useLayoutEffect, type RefObject } from "react";
import { type AgentSurfaceKey, useAgentShell } from "./agent-shell-store";
import { measureAgentSlotRect } from "./measure-agent-slot-rect";

interface UseAgentSlotSyncOptions {
  surfaceKey: AgentSurfaceKey;
  active: boolean;
  slotRef: RefObject<HTMLElement | null>;
  containerId: string;
}

/**
 * Synchronise visibilité + emplacement du slot d'une surface agent avec le store
 * global (runtime persistant monté dans Layout).
 */
export function useAgentSlotSync({
  surfaceKey,
  active,
  slotRef,
  containerId,
}: UseAgentSlotSyncOptions) {
  const markRuntimeMounted = useAgentShell((s) => s.markRuntimeMounted);
  const setVisible = useAgentShell((s) => s.setVisible);
  const setSlotRect = useAgentShell((s) => s.setSlotRect);
  const clearSurfaceVisibility = useAgentShell((s) => s.clearSurfaceVisibility);

  useEffect(() => {
    if (active) {
      markRuntimeMounted(surfaceKey);
      setVisible(surfaceKey, true);
    } else {
      clearSurfaceVisibility(surfaceKey);
    }
  }, [active, surfaceKey, markRuntimeMounted, setVisible, clearSurfaceVisibility]);

  useLayoutEffect(() => {
    if (!active) return;

    const slot = slotRef.current;
    const container = document.getElementById(containerId);
    if (!slot || !container) return;

    const update = () => {
      setSlotRect(surfaceKey, measureAgentSlotRect(slot, container));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(slot);
    ro.observe(container);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [active, surfaceKey, slotRef, containerId, setSlotRect]);

  useEffect(() => {
    return () => clearSurfaceVisibility(surfaceKey);
  }, [surfaceKey, clearSurfaceVisibility]);
}
