import { useEffect, useState } from "react";
import { Megaphone, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Section2 } from "@/components/settings/Section2";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState } from "@/components/common/EmptyState";
import type { ReleaseNote } from "../../praxia-bridge.d";

// Formate « 2026-06-22 » → « 22 juin 2026 » ; dégrade proprement (date brute) si
// la chaîne n'est pas une date ISO interprétable, et n'affiche rien si null.
function formatDate(date: string | null): string | null {
  if (!date) return null;
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export function ReleaseNotesSection() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [loading, setLoading] = useState(true);
  const [releases, setReleases] = useState<ReleaseNote[]>([]);

  useEffect(() => {
    let active = true;
    if (!bridge?.getReleaseNotes) {
      setLoading(false);
      return;
    }
    void bridge
      .getReleaseNotes()
      .then((result) => {
        if (active) setReleases(result.releases);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bridge]);

  if (loading) {
    return (
      <EmptyState
        icon={Megaphone}
        title="Chargement des nouveautés…"
        description="Récupération de l'historique des versions de Praxia."
      />
    );
  }

  if (releases.length === 0) {
    return (
      <EmptyState
        icon={Megaphone}
        title="Aucune note disponible"
        description="L'historique des versions n'a pas pu être affiché. Réessayez plus tard."
      />
    );
  }

  // La première entrée (la plus récente) correspond à la version en cours.
  const current = releases[0]?.version;

  return (
    <Section2
      title="Historique des versions"
      description="Ce qui a changé à chaque mise à jour de Praxia, de la plus récente à la plus ancienne."
    >
      <Card className="p-0 overflow-hidden">
        {releases.map((release, i, arr) => {
          const date = formatDate(release.date);
          const isCurrent = release.version === current;
          return (
            <div
              key={release.version}
              className={"px-5 py-4 " + (i < arr.length - 1 ? "border-b border-border" : "")}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[14px] font-semibold text-foreground">
                  v{release.version}
                </span>
                {date && (
                  <span className="text-[12px] text-muted-foreground">· {date}</span>
                )}
                {isCurrent && (
                  <StatusBadge tone="info" icon={Sparkles}>
                    Version actuelle
                  </StatusBadge>
                )}
              </div>
              {release.notes.length > 0 && (
                <ul className="mt-2.5 space-y-1.5">
                  {release.notes.map((note, n) => (
                    <li
                      key={n}
                      className="flex gap-2 text-[13px] text-muted-foreground leading-snug"
                    >
                      <span aria-hidden className="mt-1.5 size-1 rounded-full bg-muted-foreground/60 shrink-0" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </Card>
    </Section2>
  );
}
