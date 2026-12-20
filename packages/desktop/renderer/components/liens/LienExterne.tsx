import type { ComponentPropsWithoutRef } from "react";
import { estLienExterne, liensInertes } from "@/lib/liens-inertes";

/**
 * Lien vers l'extérieur. Au banc procès (liens inertes) : texte non cliquable suivi de l'adresse ; un lien interne reste
 * cliquable mais sans `target` (ni nouvelle fenêtre, ni onglet que la garde n'a pas vu naître). Sinon `<a>` inchangé.
 */
export function LienExterne({
  href,
  children,
  className,
  target,
  ...props
}: ComponentPropsWithoutRef<"a">) {
  const inertes = liensInertes();
  if (inertes && estLienExterne(href)) {
    const texte = typeof children === "string" ? children.trim() : null;
    return (
      <span className={className} data-lien-inerte="">
        {children}
        {texte === href ? null : <span className="text-muted-foreground"> ({href})</span>}
      </span>
    );
  }
  return (
    <a className={className} href={href} target={inertes ? undefined : target} {...props}>
      {children}
    </a>
  );
}
