import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface PageContainerProps extends ComponentPropsWithoutRef<"div"> {
  children: ReactNode;
}

/**
 * Conteneur de page unique pour toutes les pages "colonne" (cf. DESIGN.md §4).
 * Largeur, padding et espacement standardisés — ne PAS réintroduire de px-* ou max-w-* ad hoc.
 */
export function PageContainer({ children, className, ...rest }: PageContainerProps) {
  return (
    <div className={cn("mx-auto w-full max-w-[1200px] space-y-6 px-6 py-6", className)} {...rest}>
      {children}
    </div>
  );
}
