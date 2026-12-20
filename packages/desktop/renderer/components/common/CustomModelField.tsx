import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ONLINE_COPY } from "@/components/onboarding/onboarding-copy";

/**
 * Champ « Modèle personnalisé » (lot d3) : identifiant hors liste, retenu sans vérification par Praxia.
 * Partagé par l'accueil (mode En ligne) et Réglages › Modèle en ligne : même libellé, même mention.
 * `idPrefix` donne les id et data-testid : `<prefix>-model`, `-note`, `-verify`, `-cancel`.
 */
export function CustomModelField({
  idPrefix,
  value,
  onChange,
  onUse,
  onCancel,
  busy,
  disabled,
}: {
  idPrefix: string;
  value: string;
  onChange: (next: string) => void;
  onUse: () => void;
  onCancel: () => void;
  busy: boolean;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={`${idPrefix}-model`} className="shrink-0 text-sm font-medium leading-4">
        {ONLINE_COPY.customModelLabel}
        <span id={`${idPrefix}-note`} data-testid={`${idPrefix}-note`} className="block text-[11px] font-normal leading-[14px] text-muted-foreground">
          {ONLINE_COPY.customModelNote}
        </span>
      </label>
      <Input
        id={`${idPrefix}-model`}
        data-testid={`${idPrefix}-model`}
        spellCheck={false}
        autoComplete="off"
        autoFocus
        placeholder="identifiant du modèle"
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        className="h-8 min-w-0 flex-1 text-xs"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid={`${idPrefix}-verify`}
        disabled={disabled || value.trim() === ""}
        onClick={onUse}
      >
        {busy ? <Loader2 className="size-4 animate-spin" strokeWidth={1.5} aria-hidden /> : null}
        Utiliser
      </Button>
      <Button type="button" variant="ghost" size="sm" data-testid={`${idPrefix}-cancel`} onClick={onCancel}>
        Annuler
      </Button>
    </div>
  );
}
