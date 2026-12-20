import * as React from "react";
import { BookOpen, Check, CheckCircle2, ChevronDown, ExternalLink, Info, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { LegalApiHealthResult, LegalKnowledgeStatus, LegalPackUpdateCheck } from "../../../praxia-bridge.d";
import { LegalLibraryTable, formatCount } from "@/components/library/LegalLibraryTable";
import { libraryRowsOf, libraryTotalsFromRows } from "@/components/library/legal-library-rows";
import { formatDateFr } from "@/lib/format-date-fr";
import { LIBRARY_COPY, PACK_COPY, PRIVACY_COPY } from "../onboarding-copy";
import { formatBytes } from "../../../../electron/format-units";

export type LibraryPlan = "payant" | "gratuit";

/**
 * Étape « Votre bibliothèque juridique » : trois cartes pays. France est la seule disponible ; Canada et États-Unis
 * sont affichés inactifs, sans date promise. Chiffres et dates viennent de `/health` (bibliothèque en ligne), jamais
 * inventés : sans réponse du service, aucune donnée chiffrée.
 *
 * Bibliothèque en ligne en service (`online`) : rien à télécharger, le choix France enregistre le droit applicable.
 * Sinon : la carte France cochée déclenche le téléchargement du pack au « Suivant » (le wizard s'en charge).
 */
export function PackStep({
  licenseActivated,
  selected,
  onSelectedChange,
  onBackToAccount,
  online = false,
  franceSelected = true,
  onFranceSelectedChange,
  modelLocation = "local",
  plan,
  onHealthChange,
  healthRetry = 0,
}: {
  modelLocation?: "local" | "online";
  online?: boolean;
  franceSelected?: boolean;
  onFranceSelectedChange?: (selected: boolean) => void;
  licenseActivated: boolean;
  /** Pack local : carte France cochée → téléchargement au « Suivant ». */
  selected: boolean;
  onSelectedChange: (selected: boolean) => void;
  onBackToAccount: () => void;
  /** Compte payant ou gratuit ; par défaut, déduit de la licence. */
  plan?: LibraryPlan;
  /** État de la sonde `/health` (null pendant la lecture), pour le pied du wizard (« Réessayer »). */
  onHealthChange?: (health: LegalApiHealthResult | null) => void;
  /** Incrémenté par le wizard (« Réessayer » du pied) : relance la sonde. */
  healthRetry?: number;
}) {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const effectivePlan: LibraryPlan = plan ?? (licenseActivated ? "payant" : "gratuit");
  const paid = effectivePlan === "payant";

  const [health, setHealth] = React.useState<LegalApiHealthResult | null>(null);
  const [status, setStatus] = React.useState<LegalKnowledgeStatus | null>(null);
  const [updateCheck, setUpdateCheck] = React.useState<LegalPackUpdateCheck | null>(null);

  const [healthRequest, setHealthRequest] = React.useState(0);
  const [basesOpen, setBasesOpen] = React.useState(false);

  React.useEffect(() => {
    if (!bridge?.getLegalApiHealth) return;
    let cancelled = false;
    setHealth(null);
    bridge
      .getLegalApiHealth()
      .then((r) => {
        if (!cancelled) setHealth(r);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bridge, healthRequest, healthRetry]);
  React.useEffect(() => {
    onHealthChange?.(health);
  }, [health, onHealthChange]);
  const retryHealth = () => {
    setHealth(null);
    setHealthRequest((n) => n + 1);
  };

  React.useEffect(() => {
    if (!bridge || online) return;
    let cancelled = false;
    void bridge.getLegalKnowledgeStatus().then((s) => {
      if (!cancelled) setStatus(s);
    });
    void bridge
      .checkLegalKnowledgeUpdate?.()
      .then((check) => {
        if (!cancelled) setUpdateCheck(check);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bridge, online]);

  const installed = !online && status?.pack?.status === "installed" ? status.pack : null;
  const downloadBytes = updateCheck && updateCheck.totalBytes > 0 ? updateCheck.totalBytes : 0;
  const franceChecked = paid && (online ? franceSelected : installed !== null || selected);
  const toggleFrance = () => {
    if (!paid || installed) return;
    if (online) onFranceSelectedChange?.(!franceSelected);
    else onSelectedChange(!selected);
  };

  const contentLine = online
    ? PACK_COPY.franceOnline
    : PACK_COPY.franceLocal(downloadBytes > 0 ? formatBytes(downloadBytes) : null);

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <BookOpen className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
          Votre bibliothèque juridique
        </h1>
        <p className="text-sm text-muted-foreground">{paid ? PACK_COPY.subtitlePaid : PACK_COPY.subtitleFree}</p>
      </div>

      <FranceCard
        paid={paid}
        checked={franceChecked}
        installedVersion={installed?.version ?? null}
        onToggle={toggleFrance}
        contentLine={contentLine}
        health={health}
        open={basesOpen}
        onOpenChange={setBasesOpen}
        onRetry={retryHealth}
      />

      {basesOpen ? (
        <p
          aria-disabled="true"
          data-pack-country="unavailable"
          className="flex items-center gap-2 text-xs text-muted-foreground"
        >
          <span className="opacity-60" aria-hidden>
            🇨🇦 🇺🇸
          </span>
          Canada, États-Unis : pas encore disponibles
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <UnavailableCountry flag="🇨🇦" name="Canada" />
          <UnavailableCountry flag="🇺🇸" name="États-Unis" />
        </div>
      )}

      {paid ? (
        <PrivacyNote location={modelLocation} />
      ) : (
        <div data-testid="pack-subscription" className="space-y-1.5 rounded-lg border bg-muted/40 px-4 py-3 text-sm">
          <div className="flex items-center gap-3">
            <p className="flex-1 font-medium">{PACK_COPY.benefitsTitle}</p>
            <button
              type="button"
              onClick={onBackToAccount}
              className="inline-flex min-h-6 items-center text-xs text-muted-foreground underline underline-offset-2"
            >
              J&apos;ai déjà un compte
            </button>
            <Button variant="outline" size="sm" className="h-7" onClick={() => void window.praxia?.openPortal?.("/#tarifs")}>
              Voir l&apos;abonnement
              <ExternalLink className="size-3.5" strokeWidth={1.5} aria-hidden />
            </Button>
          </div>
          <ul className="space-y-0.5 text-muted-foreground">
            {PACK_COPY.benefits.map((b) => (
              <li key={b} className="flex items-start gap-1.5">
                <Check className="mt-0.5 size-3.5 shrink-0 text-success" strokeWidth={1.5} aria-hidden />
                {b}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function FranceCard({
  paid,
  checked,
  installedVersion,
  onToggle,
  contentLine,
  health,
  open,
  onOpenChange,
  onRetry,
}: {
  paid: boolean;
  checked: boolean;
  installedVersion: string | null;
  onToggle: () => void;
  contentLine: string;
  health: LegalApiHealthResult | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRetry: () => void;
}) {
  const totals = libraryTotalsFromRows(libraryRowsOf(health, new Date()));

  const toggle = (
      <Button
        variant="ghost"
        size="sm"
        className="ml-auto h-7 px-2"
        aria-expanded={open}
        aria-controls="pack-bases"
        data-testid="pack-bases-toggle"
        onClick={() => onOpenChange(!open)}
      >
        {open ? "Masquer les bases" : "Voir les bases"}
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} strokeWidth={1.5} aria-hidden />
      </Button>
  );

  const head = (
    <div className="flex items-start gap-4">
      <span className="text-4xl leading-none" aria-hidden>
        🇫🇷
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-2xl font-semibold tracking-tight">France</span>
          <Badge variant="outline" className="border-success/40 bg-success/10 text-foreground">
            Disponible
          </Badge>
          {!paid ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Lock className="size-3.5" strokeWidth={1.5} aria-hidden />
              Avec l&apos;abonnement
            </span>
          ) : null}
        </div>
        {open ? null : <p className="text-sm text-muted-foreground">{contentLine}</p>}
      </div>
      {paid ? (
        <span
          aria-hidden
          className={cn(
            "grid size-6 shrink-0 place-items-center rounded-full border",
            checked ? "border-primary bg-primary text-primary-foreground" : "border-input text-transparent",
          )}
        >
          <Check className="size-4" strokeWidth={2} />
        </span>
      ) : null}
    </div>
  );

  return (
    <div
      data-testid="pack-country-fr"
      className={cn(
        "rounded-xl border bg-card p-4 shadow-sm transition-colors",
        checked ? "border-primary ring-2 ring-primary/25" : "border-input",
        !paid && "opacity-80",
      )}
    >
      {paid ? (
        <button
          type="button"
          aria-pressed={checked}
          data-testid="pack-france-toggle"
          disabled={installedVersion !== null}
          onClick={onToggle}
          className="w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
        >
          {head}
        </button>
      ) : (
        head
      )}

      {open ? null : (
      <div className="mt-3 flex flex-wrap items-end gap-x-8 gap-y-2 border-t pt-3">
        {open ? null : totals ? (
          <>
            <div data-testid="pack-total-documents">
              <div className="text-2xl font-semibold tabular-nums tracking-tight">{formatCount(totals.documents)}</div>
              <div className="text-xs text-muted-foreground">documents</div>
            </div>
            {totals.lastUpdate ? (
              <div data-testid="pack-last-update">
                <div className="text-2xl font-semibold tracking-tight">{formatDateFr(totals.lastUpdate)}</div>
                <div className="text-xs text-muted-foreground">dernière mise à jour</div>
              </div>
            ) : null}
          </>
        ) : health !== null ? (
          <p data-testid="library-unavailable" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Info className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
            {PACK_COPY.listOffline}
          </p>
        ) : null}
        {installedVersion ? (
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <CheckCircle2 className="size-4 text-success" strokeWidth={1.5} aria-hidden />
            Installée sur ce Mac (version {installedVersion})
          </p>
        ) : null}
        {toggle}
      </div>
      )}

      {open ? (
        <div id="pack-bases" className="mt-3">
          <LegalLibraryTable health={health} onRetry={onRetry} headerAction={toggle} listClassName={paid ? "max-h-64" : "max-h-40"} />
        </div>
      ) : null}
    </div>
  );
}

/** Phrase du bas (deux lignes au plus) ; la réserve du masquage derrière « En savoir plus ». */
function PrivacyNote({ location }: { location: "local" | "online" }) {
  const [more, setMore] = React.useState(false);
  return (
    <p data-testid="pack-privacy" className="text-xs text-muted-foreground">
      {PRIVACY_COPY.libraryPrivacy(location)}{" "}
      {more ? (
        PRIVACY_COPY.libraryPrivacyMore
      ) : (
        <button
          type="button"
          aria-expanded={false}
          onClick={() => setMore(true)}
          className="inline-flex min-h-6 items-center underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {LIBRARY_COPY.more}
        </button>
      )}
    </p>
  );
}

/** Pays pas encore disponible : affiché, jamais sélectionnable ni focalisable, sans date promise. */
function UnavailableCountry({ flag, name }: { flag: string; name: string }) {
  return (
    <div aria-disabled="true" data-pack-country="unavailable" className="rounded-xl border border-dashed bg-muted/30 px-4 py-3 text-muted-foreground">
      <div className="flex items-center gap-3">
        <span className="text-3xl leading-none opacity-60" aria-hidden>
          {flag}
        </span>
        <div className="min-w-0 space-y-1">
          <div className="text-lg font-semibold tracking-tight">{name}</div>
          <Badge variant="outline" className="font-normal">
            Pas encore disponible
          </Badge>
        </div>
      </div>
    </div>
  );
}
