import type { CaseClientRole } from "@/lib/api/cases";

export const CLIENT_ROLE_LABELS: Record<CaseClientRole, string> = {
  demandeur: "Le demandeur",
  defendeur: "Le défendeur",
  autre: "Autre",
};

const OPTIONS: ReadonlyArray<{ value: CaseClientRole; label: string }> = [
  { value: "demandeur", label: "Le demandeur" },
  { value: "defendeur", label: "Le défendeur" },
  { value: "autre", label: "Autre" },
];

export interface ClientRoleFieldProps {
  /** Préfixe d'identifiants (unique par dialogue). */
  idPrefix: string;
  value: CaseClientRole | null;
  onChange: (role: CaseClientRole) => void;
  /** Affiche la mention « obligatoire » quand la partie représentée est requise. */
  required?: boolean;
  /** Message d'erreur affiché sous le champ. */
  error?: string | null;
}

/** Choix de la partie que l'avocat représente (groupe de boutons radio accessible). */
export function ClientRoleField({ idPrefix, value, onChange, required, error }: ClientRoleFieldProps) {
  const labelId = `${idPrefix}-role-label`;
  const errorId = `${idPrefix}-role-error`;
  return (
    <div className="space-y-1.5">
      <p id={labelId} className="text-sm font-medium leading-none text-foreground">
        Vous représentez
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-destructive">
            *
          </span>
        )}
      </p>
      <div role="radiogroup" aria-labelledby={labelId} aria-required={required || undefined} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} className="flex flex-wrap gap-x-5 gap-y-2">
        {OPTIONS.map((o) => {
          const id = `${idPrefix}-role-${o.value}`;
          return (
            <div key={o.value} className="flex items-center gap-2">
              <input
                id={id}
                type="radio"
                name={`${idPrefix}-role`}
                value={o.value}
                checked={value === o.value}
                onChange={() => onChange(o.value)}
                className="size-4 accent-primary"
              />
              <label htmlFor={id} className="text-sm text-foreground">
                {o.label}
              </label>
            </div>
          );
        })}
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-[12.5px] text-destructive">
          {error}
        </p>
      )}
      {required && <p className="text-[12px] text-muted-foreground">Obligatoire : l'assistant rédige pour cette partie.</p>}
    </div>
  );
}
