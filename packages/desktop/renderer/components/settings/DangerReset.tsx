import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Section2 } from "./Section2";

export function DangerReset() {
  return (
    <Section2 title="Zone sensible" description="Actions irréversibles.">
      <Card className="border-destructive/40">
        <div className="px-5 py-4 flex items-center gap-4">
          <span className="size-10 rounded-lg bg-destructive/10 text-destructive grid place-items-center shrink-0">
            <Trash2 size={16} strokeWidth={1.5} />
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-[13.5px] font-semibold text-foreground">
              Réinitialiser Praxia sur ce Mac
            </p>
            <p className="text-[12px] text-muted-foreground mt-0.5">
              Supprime modèles, index locaux et préférences. Les affaires client restent à leur
              emplacement défini.
            </p>
          </div>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            aria-label="Réinitialiser Praxia sur ce Mac"
            className="shrink-0"
          >
            Réinitialiser
          </Button>
        </div>
      </Card>
    </Section2>
  );
}
