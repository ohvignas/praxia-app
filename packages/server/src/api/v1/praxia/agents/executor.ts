import type { NodeRuntime, NodeRuntimeCtx, RuntimeNode } from "./node-runtime.js";
import { toItems, resolveConfig, type Item } from "./data-refs.js";

export interface ExecGraph { nodes: RuntimeNode[]; edges: Array<{ id: string; source: string; target: string }> }
export type ExecEvent =
  | { type: "node-start"; nodeId: string; label: string }
  | { type: "node-done"; nodeId: string; label: string; output: unknown }
  | { type: "node-skipped"; nodeId: string; label: string }
  | { type: "node-error"; nodeId: string; label: string; error: string }
  | { type: "run-done"; status: "success" | "error" };
export interface RunGraphOptions { runtime: Record<string, NodeRuntime>; onEvent: (e: ExecEvent) => void; ctx?: NodeRuntimeCtx }
export interface RunGraphResult { status: "success" | "error"; outputs: Record<string, Item[]> }

/** Ordre topologique (Kahn). Les cycles sont ignorés (nodes restants ajoutés en fin). */
function topoOrder(graph: ExecGraph): RuntimeNode[] {
  const indeg = new Map<string, number>(graph.nodes.map((n) => [n.id, 0]));
  for (const e of graph.edges) indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const queue = graph.nodes.filter((n) => (indeg.get(n.id) ?? 0) === 0).map((n) => n.id);
  const order: RuntimeNode[] = [];
  const seen = new Set<string>();
  while (queue.length) {
    const id = queue.shift() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    const n = byId.get(id); if (n) order.push(n);
    for (const e of graph.edges.filter((x) => x.source === id)) {
      indeg.set(e.target, (indeg.get(e.target) ?? 0) - 1);
      if ((indeg.get(e.target) ?? 0) <= 0) queue.push(e.target);
    }
  }
  for (const n of graph.nodes) if (!seen.has(n.id)) order.push(n); // nodes orphelins/cycliques
  return order;
}

/** Sous-graphe = le node cible + tous ses ancêtres (prédécesseurs transitifs).
 *  Sert à « Exécuter ce module » : on rejoue la chaîne amont pour donner de vraies
 *  entrées au node visé. */
export function ancestorSubgraph(graph: ExecGraph, nodeId: string): ExecGraph {
  const keep = new Set<string>([nodeId]);
  let added = true;
  while (added) {
    added = false;
    for (const e of graph.edges) {
      if (keep.has(e.target) && !keep.has(e.source)) { keep.add(e.source); added = true; }
    }
  }
  return {
    nodes: graph.nodes.filter((n) => keep.has(n.id)),
    edges: graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target)),
  };
}

export async function runGraph(graph: ExecGraph, opts: RunGraphOptions): Promise<RunGraphResult> {
  if (graph.nodes.length === 0) {
    opts.onEvent({
      type: "node-error",
      nodeId: "__graph__",
      label: "Graphe",
      error: "Aucun module configuré",
    });
    opts.onEvent({ type: "run-done", status: "error" });
    return { status: "error", outputs: {} };
  }

  const order = topoOrder(graph);
  const outputs: Record<string, Item[]> = {};
  const incoming = (id: string) => graph.edges.filter((e) => e.target === id).flatMap((e) => outputs[e.source] ?? []);
  const parents = new Map<string, string[]>();
  for (const node of graph.nodes) parents.set(node.id, []);
  for (const edge of graph.edges) {
    parents.set(edge.target, [...(parents.get(edge.target) ?? []), edge.source]);
  }
  const failedNodes = new Set<string>();
  let status: "success" | "error" = "success";
  for (const node of order) {
    const label = node.data.label ?? node.type;
    const hasFailedParent = (parents.get(node.id) ?? []).some((parentId) => failedNodes.has(parentId));
    if (hasFailedParent) {
      failedNodes.add(node.id);
      status = "error";
      opts.onEvent({ type: "node-skipped", nodeId: node.id, label });
      continue;
    }
    if (node.data.disabled) {
      outputs[node.id] = incoming(node.id);
      opts.onEvent({ type: "node-skipped", nodeId: node.id, label });
      continue;
    }
    opts.onEvent({ type: "node-start", nodeId: node.id, label });
    const runtime = opts.runtime[node.type];
    if (!runtime) {
      failedNodes.add(node.id);
      status = "error";
      opts.onEvent({ type: "node-error", nodeId: node.id, label, error: `Aucun runtime pour le type « ${node.type} »` });
      continue;
    }
    try {
      const resolved = { ...node, data: { ...node.data, config: resolveConfig(node.data.config ?? {}, outputs) } };
      const res = await runtime.run(resolved, incoming(node.id), opts.ctx);
      if (res.ok) {
        outputs[node.id] = toItems(res.output);
        opts.onEvent({ type: "node-done", nodeId: node.id, label, output: res.output });
      } else {
        failedNodes.add(node.id);
        status = "error";
        opts.onEvent({ type: "node-error", nodeId: node.id, label, error: res.error ?? "échec" });
      }
    } catch (e) {
      failedNodes.add(node.id);
      status = "error";
      opts.onEvent({ type: "node-error", nodeId: node.id, label, error: e instanceof Error ? e.message : String(e) });
    }
  }
  opts.onEvent({ type: "run-done", status });
  return { status, outputs };
}
