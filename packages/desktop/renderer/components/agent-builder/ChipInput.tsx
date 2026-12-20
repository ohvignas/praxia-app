// packages/desktop/renderer/components/agent-builder/ChipInput.tsx
import { useState } from "react";
import { Plus } from "lucide-react";
import { parseSegments, insertRef } from "@/lib/agents/refs";

export interface RefSource { nodeId: string; label: string; fields: string[] }

function labelFor(sources: RefSource[], nodeId: string, path: string): string {
  const s = sources.find((x) => x.nodeId === nodeId);
  return `${s?.label ?? nodeId} · ${path}`;
}

export function ChipInput({ value, sources, onChange, multiline, placeholder }: {
  value: string;
  sources: RefSource[];
  onChange: (v: string) => void;
  multiline?: boolean;
  placeholder?: string | undefined;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const segments = parseSegments(value);
  const hasRefs = segments.some((s) => s.kind === "ref");
  const common = "w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring";

  return (
    <div className="space-y-1.5">
      {multiline ? (
        <textarea rows={4} className={common + " resize-y"} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input className={common} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}

      <div className="relative">
        <button type="button" onClick={() => setPickerOpen((o) => !o)}
          className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground">
          <Plus size={12} strokeWidth={1.5} /> Insérer une donnée
        </button>
        {pickerOpen && (
          <div className="absolute z-30 mt-1 w-[260px] max-h-[240px] overflow-auto rounded-md border border-border bg-card shadow-lg p-1">
            {sources.length === 0 || sources.every((s) => s.fields.length === 0) ? (
              <p className="px-2 py-2 text-[12px] text-muted-foreground">Lance un test pour voir les données disponibles.</p>
            ) : sources.map((s) => (
              <div key={s.nodeId} className="px-1 py-1">
                <p className="px-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{s.label}</p>
                {s.fields.map((f) => (
                  <button key={f} type="button"
                    onClick={() => { onChange(insertRef(value, s.nodeId, f)); setPickerOpen(false); }}
                    className="w-full text-left px-2 py-1 rounded text-[12.5px] text-foreground hover:bg-muted">{f}</button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {hasRefs && (
        <div className="text-[11.5px] text-muted-foreground flex flex-wrap items-center gap-1">
          <span className="text-muted-foreground/70">Aperçu :</span>
          {segments.map((seg, i) => seg.kind === "text"
            ? <span key={i} className="text-foreground">{seg.text}</span>
            : <span key={i} className="inline-flex items-center rounded bg-primary/10 text-foreground px-1.5 py-0.5 text-[11px]">📎 {labelFor(sources, seg.nodeId, seg.path)}</span>)}
        </div>
      )}
    </div>
  );
}
