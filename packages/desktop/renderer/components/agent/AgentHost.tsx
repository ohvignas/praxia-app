import { useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import type { AgentSlotRect } from "@/lib/agent/agent-shell-store";

interface AgentHostProps {
  hostId: string;
  containerId: string;
  visible: boolean;
  slotRect: AgentSlotRect | null;
  visibleTestId: string;
  backgroundTestId: string;
  children: ReactNode;
}

/**
 * Hôte DOM persistant pour un runtime agent : le contenu est toujours porté dans
 * le même nœud (portal) pour ne jamais remonter React lors des changements de page.
 */
export function AgentHost({
  hostId,
  containerId,
  visible,
  slotRect,
  visibleTestId,
  backgroundTestId,
  children,
}: AgentHostProps) {
  const [hostEl, setHostEl] = useState<HTMLDivElement | null>(null);
  const container = typeof document !== "undefined" ? document.getElementById(containerId) : null;

  if (!container) return null;

  const show = visible && slotRect !== null;

  return (
    <>
      {createPortal(
        <div
          id={hostId}
          ref={setHostEl}
          data-testid={show ? visibleTestId : backgroundTestId}
          className={
            show
              ? "absolute z-[5] flex min-h-0 flex-col overflow-hidden bg-background"
              : "pointer-events-none fixed left-0 top-0 h-px w-px overflow-hidden opacity-0"
          }
          style={
            show && slotRect
              ? {
                  top: slotRect.top,
                  left: slotRect.left,
                  width: slotRect.width,
                  height: slotRect.height,
                }
              : undefined
          }
          aria-hidden={!show}
        />,
        container,
      )}
      {hostEl ? createPortal(children, hostEl) : null}
    </>
  );
}
