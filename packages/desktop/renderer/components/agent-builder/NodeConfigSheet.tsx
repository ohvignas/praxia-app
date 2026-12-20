// packages/desktop/renderer/components/agent-builder/NodeConfigSheet.tsx
import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NODE_CONFIG_SCHEMAS, type ConfigField } from "@/lib/agents/node-config";
import { ChipInput, type RefSource } from "./ChipInput";

export interface ConfigNode { id: string; kind: string; type: string; label: string; config?: Record<string, unknown> }

function Field({ field, value, onChange, sources }: { field: ConfigField; value: unknown; onChange: (v: string) => void; sources: RefSource[] }) {
  const id = `cfg-${field.key}`;
  const common = "w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring";
  if (field.type === "text" || field.type === "textarea") {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>{field.label}</Label>
        <ChipInput value={String(value ?? "")} sources={sources} onChange={onChange} multiline={field.type === "textarea"} placeholder={field.placeholder} />
        {field.help && <p className="text-[11px] text-muted-foreground">{field.help}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{field.label}</Label>
      {field.type === "select" ? (
        <select id={id} className={common} value={String(value ?? field.default ?? "")} onChange={(e) => onChange(e.target.value)}>
          {field.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : (
        <Input id={id} type="number" value={String(value ?? "")} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
      {field.help && <p className="text-[11px] text-muted-foreground">{field.help}</p>}
    </div>
  );
}

export function NodeConfigSheet({ open, node, sources = [], onSave, onClose }: {
  open: boolean;
  node: ConfigNode | null;
  sources?: RefSource[];
  onSave: (config: Record<string, unknown>) => void;
  onClose: () => void;
}) {
  const schema = node ? NODE_CONFIG_SCHEMAS[node.type] : undefined;
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  useEffect(() => { setDraft(node?.config ?? {}); }, [node]);

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent>
        {node && schema ? (
          <>
            <SheetHeader>
              <SheetTitle>{node.label}</SheetTitle>
              <SheetDescription>Configurez ce module.</SheetDescription>
            </SheetHeader>
            <div className="flex-1 overflow-auto px-5 py-4 space-y-4">
              {schema.fields.map((f) => (
                <Field key={f.key} field={f} value={draft[f.key]} sources={sources} onChange={(v) => setDraft((d) => ({ ...d, [f.key]: v }))} />
              ))}
            </div>
            <div className="px-5 py-3 border-t border-border flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>Annuler</Button>
              <Button type="button" size="sm" onClick={() => onSave(draft)}>Appliquer</Button>
            </div>
          </>
        ) : (
          <SheetHeader><SheetTitle>Module non configurable</SheetTitle></SheetHeader>
        )}
      </SheetContent>
    </Sheet>
  );
}
