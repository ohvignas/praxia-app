// packages/desktop/renderer/components/agent-builder/FlowNode.tsx
import { Handle, Position, type NodeProps, type Node, useReactFlow } from "@xyflow/react";
import { Trash2, MoreHorizontal, Play } from "lucide-react";
import { findBlock } from "@/lib/agents/blocks";
import { summarizeConfig } from "@/lib/agents/node-config";
import { useNodeMenu } from "./node-menu-context";
import type { PraxiaNodeData } from "@/lib/agents/graph";

// React Flow v12: NodeProps is generic over the Node type, not the data type.
type PraxiaNode = Node<PraxiaNodeData, "praxia">;

const TONE: Record<string, string> = {
  trigger: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  agent: "bg-primary text-primary-foreground",
  tool: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  logic: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  output: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
};

export function FlowNode({ id, data, selected }: NodeProps<PraxiaNode>) {
  const { deleteElements } = useReactFlow();
  const menu = useNodeMenu();
  const block = findBlock(data.kind, data.subtype);
  const Icon = block?.icon;
  const disabled = Boolean(data.disabled);

  function onDelete(e: React.MouseEvent) {
    e.stopPropagation();
    void deleteElements({ nodes: [{ id }] });
  }
  function onMore(e: React.MouseEvent) {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    menu?.open(id, r.left, r.bottom + 4);
  }
  function onRun(e: React.MouseEvent) {
    e.stopPropagation();
    menu?.runNode(id);
  }

  return (
    <div className="group/node relative">
      {/* Toolbar — visible on hover or select */}
      <div className={
        "absolute -top-8 left-1/2 -translate-x-1/2 inline-flex items-center gap-0.5 rounded-md bg-card border border-border shadow-md px-1 py-0.5 z-10 transition-opacity " +
        (selected ? "opacity-100" : "opacity-0 group-hover/node:opacity-100")
      }>
        <button type="button" aria-label="Exécuter ce module" onClick={onRun}
          className="size-6 grid place-items-center rounded text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-500/10">
          <Play size={12} strokeWidth={1.5} />
        </button>
        <button type="button" aria-label="Supprimer ce module" onClick={onDelete}
          className="size-6 grid place-items-center rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10">
          <Trash2 size={13} strokeWidth={1.5} />
        </button>
        <button type="button" aria-label="Options du module" onClick={onMore}
          className="size-6 grid place-items-center rounded text-muted-foreground hover:text-foreground hover:bg-muted">
          <MoreHorizontal size={14} strokeWidth={1.5} />
        </button>
      </div>

      <div
        className={
          "rounded-xl border bg-card w-[210px] " +
          (selected ? "border-primary shadow-lg ring-4 ring-ring/30" : "border-border shadow-sm") +
          (disabled ? " opacity-50" : "")
        }
      >
        {data.kind !== "trigger" && <Handle type="target" position={Position.Left} />}
        <div className="px-3.5 py-3 flex items-start gap-2.5">
          <span className={"size-8 rounded-md grid place-items-center shrink-0 " + (TONE[data.kind] ?? TONE.tool)}>
            {Icon ? <Icon size={15} strokeWidth={1.5} /> : null}
          </span>
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-foreground leading-tight truncate">
              {data.label}{disabled && <span className="ml-1 text-muted-foreground font-normal">· désactivé</span>}
            </p>
            <p className="text-[10.5px] text-muted-foreground leading-tight mt-0.5 truncate">{block?.subtitle ?? data.subtype}</p>
            <p className="text-[10.5px] text-muted-foreground leading-tight mt-0.5 truncate">
              {summarizeConfig({ kind: data.kind, type: data.subtype, config: data.config })}
            </p>
          </div>
        </div>
        {data.kind !== "output" && <Handle type="source" position={Position.Right} />}
      </div>
    </div>
  );
}
