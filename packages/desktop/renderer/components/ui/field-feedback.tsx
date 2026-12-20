import type { ReactNode } from "react";

/** Astérisque visible d'un champ obligatoire (le champ porte aussi aria-required). */
export function RequiredMark() {
  return (
    <span aria-hidden="true" className="text-destructive">
      *
    </span>
  );
}

/** Message d'erreur affiché sous le champ, relié par aria-describedby. */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="text-[12.5px] text-destructive">
      {children}
    </p>
  );
}
