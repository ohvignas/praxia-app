import { useEffect, useState } from "react";
import { Building2 } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { Section2 } from "@/components/settings/Section2";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCabinet } from "@/hooks/useCabinet";
import { updateCabinet } from "@/lib/api/cabinet";
import { messageUtilisateur } from "@/lib/api/user-message";

export function CabinetSection() {
  const cabinet = useCabinet();
  const [name, setName] = useState("");
  const [jurisdiction, setJurisdiction] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Seed the form once the cabinet loads.
  useEffect(() => {
    if (cabinet.data) {
      setName(cabinet.data.name);
      setJurisdiction(cabinet.data.jurisdiction_id ?? "");
    }
  }, [cabinet.data]);

  if (cabinet.loading) {
    return <p className="text-sm text-muted-foreground">Chargement…</p>;
  }

  if (cabinet.error) {
    return (
      <EmptyState
        icon={Building2}
        title="Cabinet indisponible"
        description={`Les informations du cabinet n'ont pas pu être chargées. ${messageUtilisateur(cabinet.error)}`}
        action={
          <Button type="button" size="sm" onClick={cabinet.reload}>
            Réessayer
          </Button>
        }
      />
    );
  }

  const canSave = name.trim().length > 0 && !saving;

  const onSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await updateCabinet({
        name: name.trim(),
        jurisdiction_id: jurisdiction.trim() === "" ? null : jurisdiction.trim(),
      });
      cabinet.reload();
      setSaved(true);
    } catch (err) {
      setError(`Enregistrement impossible. ${messageUtilisateur(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section2
      title="Informations du cabinet"
      description="Visibles par tous les sièges du cabinet. Stockées localement, chiffrées sur ce Mac."
    >
      <div className="rounded-lg border border-border bg-card p-4 space-y-3 max-w-[560px]">
        <div className="space-y-1.5">
          <Label htmlFor="cabinet-name">Raison sociale</Label>
          <Input
            id="cabinet-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
            placeholder="Cabinet Dupont & Associés"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cabinet-jurisdiction">Juridiction principale</Label>
          <Input
            id="cabinet-jurisdiction"
            value={jurisdiction}
            onChange={(e) => {
              setJurisdiction(e.target.value);
              setSaved(false);
            }}
            placeholder="FR"
          />
          <p className="text-[11.5px] text-muted-foreground">
            Droit applicable par défaut aux nouvelles affaires (FR pour la France).
          </p>
        </div>
        {error && <p className="text-[12.5px] text-destructive">{error}</p>}
        <div className="flex items-center justify-end gap-3">
          {saved && <span className="text-[12.5px] text-muted-foreground">Enregistré.</span>}
          <Button type="button" size="sm" onClick={onSave} disabled={!canSave}>
            {saving ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </div>
      </div>
    </Section2>
  );
}
