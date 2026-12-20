import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface FormFieldProps {
  label: string;
  defaultValue?: string;
  mono?: boolean;
  textarea?: boolean;
  full?: boolean;
}

export function FormField({ label, defaultValue, mono, textarea, full }: FormFieldProps) {
  const id = useId();
  return (
    <div className={full ? "col-span-2" : ""}>
      <Label htmlFor={id} className="text-[11.5px] text-muted-foreground block mb-1">
        {label}
      </Label>
      {textarea ? (
        // shadcn Textarea not installed — use raw textarea
        <textarea
          id={id}
          defaultValue={defaultValue}
          rows={2}
          className="w-full px-3 py-2 rounded-md border border-border bg-card text-[13px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40 resize-none"
        />
      ) : (
        <Input
          id={id}
          type="text"
          defaultValue={defaultValue}
          className={
            "h-9 text-[13px] text-foreground " +
            (mono ? "font-mono text-[12.5px]" : "")
          }
        />
      )}
    </div>
  );
}
