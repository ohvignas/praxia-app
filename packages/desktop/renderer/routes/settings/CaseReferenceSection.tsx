import { useState } from "react";
import { Section2 } from "@/components/settings/Section2";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatCaseReference,
  loadCaseReferenceSettings,
  saveCaseReferenceSettings,
} from "@/lib/cases/case-reference";

export function CaseReferenceSection() {
  const initial = loadCaseReferenceSettings();
  const [prefix, setPrefix] = useState(initial.prefix);
  const [next, setNext] = useState(String(initial.next));
  const [saved, setSaved] = useState(false);

  const year = new Date().getFullYear();
  const parsedNext = Math.max(1, Number.parseInt(next, 10) || 1);
  const preview = formatCaseReference(prefix.trim() || "AFF", year, parsedNext);

  function onSave() {
    saveCaseReferenceSettings({
      prefix: prefix.trim() || "AFF",
      next: parsedNext,
      year,
    });
    setPrefix(prefix.trim() || "AFF");
    setNext(String(parsedNext));
    setSaved(true);
  }

  return (
    <Section2
      title="Numérotation des affaires"
      description="Préfixe et compteur utilisés à l'ouverture de « Nouvelle affaire ». La référence reste éditable."
    >
      <div className="max-w-[560px] space-y-3 rounded-lg border border-border bg-card p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="case-ref-prefix">Préfixe</Label>
            <Input
              id="case-ref-prefix"
              value={prefix}
              maxLength={12}
              onChange={(e) => {
                setPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                setSaved(false);
              }}
              placeholder="AFF"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="case-ref-next">Prochain numéro</Label>
            <Input
              id="case-ref-next"
              inputMode="numeric"
              value={next}
              onChange={(e) => {
                setNext(e.target.value.replace(/\D/g, ""));
                setSaved(false);
              }}
              placeholder="1"
            />
          </div>
        </div>
        <p className="text-[12.5px] text-muted-foreground">
          Prochaine référence :{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px] text-foreground">
            {preview}
          </code>
        </p>
        <div className="flex items-center justify-end gap-3">
          {saved && <span className="text-[12.5px] text-muted-foreground">Enregistré.</span>}
          <Button type="button" size="sm" onClick={onSave}>
            Enregistrer
          </Button>
        </div>
      </div>
    </Section2>
  );
}
