// packages/desktop/renderer/components/agent-builder/BlocksLibrary.tsx
import { BLOCK_GROUPS, AGENT_BLOCK, type BlockDef } from "@/lib/agents/blocks";

function onDragStart(e: React.DragEvent, block: BlockDef) {
  if (block.comingSoon) return;
  e.dataTransfer.setData("application/praxia-block", JSON.stringify({ kind: block.kind, type: block.type, label: block.name }));
  e.dataTransfer.effectAllowed = "move";
}

function Item({ block }: { block: BlockDef }) {
  const Icon = block.icon;
  const comingSoon = Boolean(block.comingSoon);
  return (
    <button
      type="button"
      draggable={!comingSoon}
      aria-disabled={comingSoon || undefined}
      onDragStart={(e) => onDragStart(e, block)}
      className={"w-full px-2 py-1.5 flex items-center gap-2.5 rounded-md border border-transparent text-left " + (comingSoon ? "opacity-50 cursor-not-allowed" : "hover:bg-card hover:shadow-sm hover:border-border")}
    >
      <span className="size-7 rounded-md bg-card border border-border grid place-items-center text-muted-foreground shrink-0">
        <Icon size={13} strokeWidth={1.5} />
      </span>
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-foreground truncate inline-flex items-center gap-1.5">
          {block.name}
        </p>
        <p className="text-[10.5px] text-muted-foreground truncate">{block.subtitle}</p>
      </div>
    </button>
  );
}

export function BlocksLibrary() {
  return (
    <aside className="w-[220px] border-r border-border bg-muted/30 flex flex-col shrink-0 overflow-auto">
      <div className="px-2 py-2">
        <div className="px-1.5 py-1 text-[10.5px] font-semibold tracking-wider uppercase text-muted-foreground">Cœur</div>
        <Item block={AGENT_BLOCK} />
      </div>
      {BLOCK_GROUPS.map((g) => (
        <div key={g.label} className="px-2 py-2">
          <div className="px-1.5 py-1 text-[10.5px] font-semibold tracking-wider uppercase text-muted-foreground">{g.label}</div>
          <div className="space-y-1">{g.blocks.filter((b) => !b.comingSoon).map((b) => <Item key={b.type} block={b} />)}</div>
        </div>
      ))}
    </aside>
  );
}
