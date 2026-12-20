import { ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { MaskedCounts } from "@/lib/agent/citation-check";

const LABELS: Array<[keyof MaskedCounts, string, string]> = [
  ["article", "article", "articles"],
  ["chiffre", "chiffre ou taux", "chiffres ou taux"],
  ["jurisprudence", "arrêt", "arrêts"],
];

/**
 * Bandeau sous une réponse : éléments (articles, chiffres, taux, arrêts) que la bibliothèque
 * juridique n'a pas renvoyés et que le serveur a remplacés par « [non trouvé dans la
 * bibliothèque] ». Seuls les comptes sont connus : la valeur masquée n'est conservée nulle part.
 */
export function CitationCheckBanner({ masked }: { masked: MaskedCounts | null }) {
  if (!masked) return null;
  return (
    <div
      role="status"
      className="mt-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-[13px] text-muted-foreground"
    >
      <div className="flex items-center gap-2">
        <ShieldAlert size={14} strokeWidth={1.5} className="shrink-0" />
        <span>Éléments masqués : non trouvés dans la bibliothèque juridique.</span>
      </div>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {LABELS.filter(([k]) => masked[k] > 0).map(([k, one, many]) => (
          <li key={k}>
            <Badge variant="outline">{`${masked[k]} ${masked[k] > 1 ? many : one}`}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}
