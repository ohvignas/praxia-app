// packages/desktop/renderer/lib/agents/graph.ts
import type { Node, Edge } from "@xyflow/react";

export type AgentNodeKind = "trigger" | "agent" | "tool" | "logic" | "output";
export interface AgentFlowNode {
  id: string;
  kind: AgentNodeKind;
  type: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
}
export interface AgentFlowEdge { id: string; source: string; target: string }
export interface AgentGraph { nodes: AgentFlowNode[]; edges: AgentFlowEdge[] }
export type AgentStatus = "draft" | "active" | "paused";

export interface PraxiaNodeData extends Record<string, unknown> {
  kind: AgentNodeKind;
  subtype: string;
  label: string;
  config?: Record<string, unknown>;
  /** Module désactivé : affiché grisé, sauté à l'exécution. */
  disabled?: boolean;
}

export function toReactFlow(graph: AgentGraph): { nodes: Node<PraxiaNodeData>[]; edges: Edge[] } {
  const nodes: Node<PraxiaNodeData>[] = graph.nodes.map((n) => ({
    id: n.id,
    type: "praxia",
    position: n.position,
    data: { ...n.data, kind: n.kind, subtype: n.type, label: String(n.data.label ?? n.type) },
  }));
  const edges: Edge[] = graph.edges.map((e) => ({ id: e.id, source: e.source, target: e.target }));
  return { nodes, edges };
}

export function fromReactFlow(nodes: Node<PraxiaNodeData>[], edges: Edge[]): AgentGraph {
  return {
    nodes: nodes.map((n) => {
      const { kind, subtype, ...rest } = n.data;
      return { id: n.id, kind, type: subtype, position: { x: n.position.x, y: n.position.y }, data: rest };
    }),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
  };
}

/** « Aucune étape », « 1 étape », « 2 étapes ». */
export function stepCountLabel(n: number): string {
  if (n === 0) return "Aucune étape";
  return n === 1 ? "1 étape" : `${n} étapes`;
}

export function summarizeGraph(graph: AgentGraph): { triggerLabel: string; stepCount: number } {
  const trigger = graph.nodes.find((n) => n.kind === "trigger");
  return {
    triggerLabel: trigger ? String(trigger.data.label ?? trigger.type) : "Aucun déclencheur",
    stepCount: graph.nodes.length,
  };
}
