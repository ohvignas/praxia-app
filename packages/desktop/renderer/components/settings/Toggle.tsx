export interface ToggleProps {
  on: boolean;
  disabled?: boolean | undefined;
  onClick?: (() => void) | undefined;
  /** Nom accessible de l'interrupteur (obligatoire pour un lecteur d'écran). */
  label?: string | undefined;
}

export function Toggle({ on, disabled, onClick, label }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={
        "inline-block w-9 h-5 rounded-full relative transition-colors shrink-0 " +
        (disabled
          ? on
            ? "bg-muted-foreground/40"
            : "bg-muted"
          : on
            ? "bg-primary"
            : "bg-muted")
      }
    >
      <span
        className={
          "absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-all " +
          (on ? "left-[18px]" : "left-0.5")
        }
      />
    </button>
  );
}
