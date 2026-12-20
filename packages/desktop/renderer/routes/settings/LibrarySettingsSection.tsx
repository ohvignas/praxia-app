import { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, BookOpen, Check, ChevronDown, Loader2, MessageSquare, RefreshCw, WifiOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Section2 } from "@/components/settings/Section2";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { AliaContext } from "@/components/alia/AliaProvider";
import { useLegalApiHealth } from "@/hooks/useLegalApiHealth";
import { LocalPackRemovalCard } from "@/components/library/LocalPackRemovalCard";
import {
  PENDING,
  buildSourceRows,
  connectionOf,
  onlineJurisdictions,
  servedPackOf,
  type ConnectionState,
} from "@/lib/legal-api-status";

// ADR-033 : la recherche juridique passe par le serveur `praxia-legal-api`. Ce panneau montre
// l'état EN LIGNE (connexion, version servie, sources) ; il ne propose aucun téléchargement.
// Le code du pack local (hooks, IPC, main) reste en place pour ses autres usages.

const STATE_ICON: Record<ConnectionState, LucideIcon> = {
  checking: Loader2,
  connected: Check,
  starting: Loader2,
  offline: WifiOff,
  error: AlertTriangle,
};

const timeFr = (iso: string): string =>
  new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

export function LibrarySettingsSection() {
  const { result, unavailable, checking, refresh } = useLegalApiHealth();
  // Contexte facultatif : hors AliaProvider (aperçus isolés), le bouton ouvre seulement l'assistant.
  const alia = useContext(AliaContext);
  const navigate = useNavigate();
  const [sourcesOpen, setSourcesOpen] = useState(false);

  if (unavailable) {
    return (
      <EmptyState
        icon={BookOpen}
        title="Bibliothèque indisponible"
        description="Disponible dans l'application Praxia installée sur votre Mac."
      />
    );
  }

  const connection = connectionOf(result);
  const pack = servedPackOf(result);
  const sources = buildSourceRows(result);
  const ConnIcon = STATE_ICON[connection.state];

  const openChat = () => {
    alia?.requestNewThread();
    navigate("/assistant");
  };

  return (
    <Section2
      title="Bibliothèque juridique"
      description="La recherche juridique interroge le serveur Praxia en ligne. Aucun corpus n'est téléchargé sur ce Mac."
      right={
        <button
          type="button"
          onClick={refresh}
          disabled={checking}
          className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-border bg-card text-[12.5px] text-foreground hover:bg-muted shrink-0 disabled:opacity-60"
        >
          <RefreshCw size={12} strokeWidth={1.5} className={checking ? "animate-spin" : ""} />
          {checking ? "Vérification…" : "Actualiser"}
        </button>
      }
    >
      <Card className="p-0 overflow-hidden">
        {onlineJurisdictions().map((j) => (
          <div key={j.id} className="px-5 py-4 flex items-start gap-4 border-b border-border">
            <span
              className="size-10 rounded-lg bg-muted grid place-items-center shrink-0 text-[20px] leading-none"
              role="img"
              aria-label={`Drapeau : ${j.label}`}
            >
              {j.flag}
            </span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-[13.5px] font-medium text-foreground">{j.label}</p>
                <span role="status" aria-live="polite">
                  <StatusBadge tone={connection.tone} icon={ConnIcon}>
                    {connection.label}
                  </StatusBadge>
                </span>
              </div>
              <p className="text-[11.5px] text-muted-foreground mt-1">
                Version servie :{" "}
                {pack.version ? <code className="font-mono text-foreground">{pack.version}</code> : PENDING}
                {" · "}mise à jour : {pack.updatedOn ?? PENDING}
                {pack.documents ? ` · ${pack.documents}` : ""}
              </p>
              <p className="text-[11.5px] text-muted-foreground mt-0.5">
                {connection.detail}
                {result ? ` Dernière vérification à ${timeFr(result.checkedAt)}.` : ""}
              </p>
            </div>
          </div>
        ))}

        <div className="border-b border-border">
          <button
            type="button"
            aria-expanded={sourcesOpen}
            aria-controls="library-sources"
            onClick={() => setSourcesOpen((v) => !v)}
            className="w-full px-5 py-3 flex items-center gap-2 text-left text-[12.5px] font-medium text-foreground hover:bg-muted/60"
          >
            <ChevronDown
              size={14}
              strokeWidth={1.5}
              className={"text-muted-foreground transition-transform " + (sourcesOpen ? "" : "-rotate-90")}
            />
            Sources contenues ({sources.length})
          </button>
          {sourcesOpen && (
            <ul id="library-sources" aria-label="Sources contenues" className="px-5 pb-3">
              {sources.map((s) => (
                <li key={s.key} data-state={s.state} className="py-2 flex items-start gap-4 border-t border-border first:border-t-0">
                  <span className="flex-1 min-w-0 text-[12.5px] text-foreground">
                    {s.label}
                    {s.note && <span className="block text-[11.5px] text-muted-foreground">{s.note}</span>}
                  </span>
                  {s.state === "not-served" ? (
                    <span className="w-[396px] shrink-0 whitespace-nowrap text-[11.5px] font-medium text-foreground">Non servie</span>
                  ) : (
                    <>
                      <span className="w-[170px] shrink-0 whitespace-nowrap text-[11.5px] text-muted-foreground">
                        Couverture : <span className={s.coverage === PENDING ? "" : "text-foreground"}>{s.coverage}</span>
                      </span>
                      <span className="w-[210px] shrink-0 whitespace-nowrap text-[11.5px] text-muted-foreground">
                        Mise à jour : <span className={s.lastUpdate === PENDING ? "" : "text-foreground"}>{s.lastUpdate}</span>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="px-5 py-3.5 flex items-center gap-3">
          <p className="flex-1 text-[11.5px] text-muted-foreground">
            Posez une question juridique : l'assistant cherche dans cette bibliothèque et cite ses sources.
          </p>
          <button
            type="button"
            onClick={openChat}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md bg-primary text-primary-foreground text-[12.5px] hover:bg-primary/90 shrink-0"
          >
            <MessageSquare size={12} strokeWidth={1.5} /> Discuter avec l'IA
          </button>
        </div>
      </Card>
      <LocalPackRemovalCard />
    </Section2>
  );
}
