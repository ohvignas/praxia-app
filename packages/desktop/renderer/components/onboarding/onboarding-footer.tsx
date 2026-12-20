import * as React from "react";
import { createPortal } from "react-dom";

/** Emplacement de l'action principale dans le pied fixe de l'accueil (fourni par OnboardingWizard). */
export const FooterSlotContext = React.createContext<HTMLElement | null>(null);

/**
 * Action principale d'une étape qui garde son propre état (Compte, Mode, Prêt) : rendue dans le pied fixe de
 * l'accueil. Hors de l'accueil (étape rendue seule, tests), elle reste sur place.
 */
export function StepFooterActions({ children }: { children: React.ReactNode }) {
  const slot = React.useContext(FooterSlotContext);
  return slot ? createPortal(children, slot) : <>{children}</>;
}

/** Raison écrite à côté de l'action principale quand elle est grisée. */
export function BlockedReason({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-right text-sm text-muted-foreground" data-testid="onboarding-blocked-reason">
      {children}
    </p>
  );
}
