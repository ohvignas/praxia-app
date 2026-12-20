// packages/desktop/renderer/components/agent-builder/__tests__/FlowNode.test.tsx
import { render, screen } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { describe, it, expect } from "vitest";
import { FlowNode } from "../FlowNode";

describe("FlowNode", () => {
  it("shows the node label and subtype", () => {
    render(
      <ReactFlowProvider>
        <FlowNode id="n1" data={{ kind: "agent", subtype: "agent", label: "Sentinelle" }} selected={false}
          type="praxia" dragging={false} zIndex={0} isConnectable selectable draggable deletable
          positionAbsoluteX={0} positionAbsoluteY={0} width={200} height={80} />
      </ReactFlowProvider>,
    );
    expect(screen.getByText("Sentinelle")).toBeTruthy();
  });
});
