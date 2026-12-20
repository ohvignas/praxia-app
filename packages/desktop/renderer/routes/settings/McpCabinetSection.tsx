import { useState, type ReactNode } from "react";
import {
  Bot,
  Check,
  ChevronRight,
  Copy,
  Link2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Section2 } from "@/components/settings/Section2";
import { RowToggle } from "@/components/settings/RowToggle";
import { Toggle } from "@/components/settings/Toggle";
import { StatusBadge } from "@/components/common/StatusBadge";
import { useMcpExternalAccess } from "@/hooks/useMcpExternalAccess";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { internalAssistantDescription, internalAssistantEnabledNotice, mcpAnonymizationNote } from "@/lib/ai-model-copy";

type ConnectionPhase = "locked" | "setup" | "ready" | "active";

function connectionPhase(info: {
  unlocked: boolean;
  hasToken: boolean;
  sseEnabled: boolean;
}): ConnectionPhase {
  if (!info.unlocked) return "locked";
  if (!info.hasToken) return "setup";
  if (!info.sseEnabled) return "ready";
  return "active";
}

function buildFullMcpConfig(sseUrl: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        "praxia-cabinet": {
          url: sseUrl,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2,
  );
}

function SetupStep({
  step,
  title,
  description,
  done,
  children,
}: {
  step: number;
  title: string;
  description: string;
  done?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="px-5 py-4 flex gap-4 border-b border-border last:border-b-0">
      <span
        className={
          "size-7 rounded-full grid place-items-center shrink-0 text-[12px] font-semibold " +
          (done
            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
            : "bg-muted text-muted-foreground")
        }
        aria-hidden
      >
        {done ? <Check size={14} strokeWidth={2} /> : step}
      </span>
      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-[13.5px] font-medium text-foreground">{title}</p>
        <p className="text-[12px] text-muted-foreground leading-relaxed">{description}</p>
        {children}
      </div>
    </div>
  );
}

function CopyField({ value, label, onCopy }: { value: string; label: string; onCopy: () => void }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <div className="flex gap-2">
        <code className="flex-1 min-w-0 text-[11px] bg-muted px-3 py-2 rounded-md truncate">{value}</code>
        <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={onCopy}>
          <Copy strokeWidth={1.5} className="size-3.5" />
          Copier
        </Button>
      </div>
    </div>
  );
}

export function McpCabinetSection() {
  const { status: aiStatus, providerName } = useAiModelSettings();
  const {
    info,
    loaded,
    refresh,
    setExternalSse,
    generateToken,
    revokeToken,
    toggleInternalConnector,
    canToggleInternal,
  } = useMcpExternalAccess();

  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [linkConfigured, setLinkConfigured] = useState(false);
  const [busy, setBusy] = useState(false);

  const copyText = async (text: string, okMessage: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ type: "ok", text: okMessage });
    } catch {
      setNotice({ type: "error", text: "Copie impossible — sélectionnez le texte à la main." });
    }
  };

  if (!loaded) {
    return <p className="text-sm text-muted-foreground">Chargement…</p>;
  }

  if (!info) {
    return (
      <Section2
        title="Connecteur MCP"
        description="Reliez une autre IA à vos affaires Praxia, sur ce Mac uniquement."
      >
        <Card className="px-5 py-4">
          <p className="text-[12.5px] text-muted-foreground">
            Praxia n&apos;est pas disponible. Ouvrez l&apos;application sur ce Mac, puis revenez ici.
          </p>
        </Card>
      </Section2>
    );
  }

  const phase = connectionPhase(info);
  const step1Done = linkConfigured;
  const step2Done = info.hasToken;
  const step3Done = info.sseEnabled;
  const fullConfig =
    revealedToken !== null ? buildFullMcpConfig(info.sseUrl, revealedToken) : null;

  const handleToggleConnection = async () => {
    if (!info.hasToken) {
      setNotice({ type: "error", text: "Générez d'abord un token de connexion (étape 2)." });
      return;
    }
    setBusy(true);
    setNotice(null);
    const result = await setExternalSse(!info.sseEnabled);
    setBusy(false);
    if (!result.ok) {
      setNotice({ type: "error", text: "Impossible de modifier le réglage. Réessayez." });
      return;
    }
    refresh();
    setNotice({
      type: "ok",
      text: info.sseEnabled ? "Connexion désactivée." : "Connecteur MCP activé.",
    });
  };

  const handleGenerateToken = async () => {
    setBusy(true);
    setNotice(null);
    const result = await generateToken();
    setBusy(false);
    if (!result.ok) {
      setNotice({
        type: "error",
        text:
          result.reason === "locked"
            ? "Déverrouillez Praxia avec votre mot de passe ou Touch ID."
            : "Échec — réessayez dans un instant.",
      });
      return;
    }
    setRevealedToken(result.token);
    refresh();
    setNotice({
      type: "ok",
      text: "Token généré — copiez-le maintenant et collez-le dans le champ « mot de passe » ou « token » de votre outil IA.",
    });
  };

  const handleRevoke = async () => {
    setBusy(true);
    await revokeToken();
    setRevealedToken(null);
    setBusy(false);
    refresh();
    setNotice({ type: "ok", text: "Accès supprimé. Aucune IA ne peut plus se connecter." });
  };

  const handleToggleInternal = async () => {
    setBusy(true);
    await toggleInternalConnector(!info.internalConnectorEnabled);
    setBusy(false);
    refresh();
    setNotice({
      type: "ok",
      text: info.internalConnectorEnabled
        ? "L'assistant intégré n'utilisera plus vos affaires automatiquement."
        : internalAssistantEnabledNotice(aiStatus, providerName),
    });
  };

  return (
    <Section2
      title="Connecteur MCP"
      description="Reliez une autre IA à vos clients et affaires via le connecteur MCP — sur ce Mac, sans cloud."
      right={
        <>
          {info.anonymizeEgress && (
            <StatusBadge tone="success" icon={ShieldCheck}>
              Données anonymisées
            </StatusBadge>
          )}
          {phase === "active" ? (
            <StatusBadge tone="success" icon={Check}>
              Connecté
            </StatusBadge>
          ) : phase === "ready" ? (
            <StatusBadge tone="warning">À activer</StatusBadge>
          ) : phase === "locked" ? (
            <StatusBadge tone="muted" icon={Lock}>
              Verrouillé
            </StatusBadge>
          ) : (
            <StatusBadge tone="muted">Non configuré</StatusBadge>
          )}
        </>
      }
    >
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3.5">
        <div className="flex items-start gap-2.5">
          <ShieldCheck
            size={16}
            strokeWidth={1.5}
            className="text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5"
            aria-hidden
          />
          <div className="space-y-1">
            <p className="text-[13px] font-medium text-emerald-900 dark:text-emerald-100">
              Sécurité : anonymisation automatique
            </p>
            <p className="text-[12px] text-emerald-800/90 dark:text-emerald-200/90 leading-relaxed">
              {mcpAnonymizationNote(aiStatus, providerName)}
            </p>
          </div>
        </div>
      </div>

      {notice && (
        <p
          role="status"
          className={
            "rounded-lg border px-4 py-2.5 text-[12.5px] " +
            (notice.type === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              : "border-destructive/30 bg-destructive/10 text-destructive")
          }
        >
          {notice.text}
        </p>
      )}

      <Card className="p-0 overflow-hidden">
        <SetupStep
          step={1}
          done={step1Done}
          title="Coller le lien dans votre IA"
          description="Dans les réglages MCP de votre outil IA, renseignez cette adresse de connexion (lien SSE)."
        >
          <CopyField
            value={info.sseUrl}
            label="Lien de connexion"
            onCopy={() => void copyText(info.sseUrl, "Lien copié.")}
          />
          <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={linkConfigured}
              onChange={(e) => setLinkConfigured(e.target.checked)}
            />
            <span className="text-[12px] text-muted-foreground">
              J&apos;ai collé ce lien dans mon outil IA
            </span>
          </label>
        </SetupStep>

        <SetupStep
          step={2}
          done={step2Done}
          title="Générer un token de connexion"
          description="Votre outil IA vous demandera un mot de passe ou token : générez-le ici et copiez-le."
        >
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              disabled={busy || !info.unlocked}
              onClick={() => void handleGenerateToken()}
            >
              {info.hasToken ? "Recréer le token" : "Générer le token"}
            </Button>
            {info.hasToken && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={busy}
                onClick={() => void handleRevoke()}
              >
                Supprimer l&apos;accès
              </Button>
            )}
          </div>
          {!info.unlocked && (
            <p className="text-[11.5px] text-amber-700 dark:text-amber-400">
              Déverrouillez Praxia pour continuer.
            </p>
          )}
          {revealedToken && (
            <CopyField
              value={revealedToken}
              label="Token à coller dans votre IA (affiché une seule fois)"
              onCopy={() => void copyText(revealedToken, "Token copié.")}
            />
          )}
          {info.hasToken && !revealedToken && (
            <p className="text-[11.5px] text-muted-foreground">
              Token perdu ? Cliquez sur « Recréer le token » — l&apos;ancien ne fonctionnera plus.
            </p>
          )}
        </SetupStep>

        <div className="px-5 py-4 flex gap-4">
          <span
            className={
              "size-7 rounded-full grid place-items-center shrink-0 text-[12px] font-semibold " +
              (step3Done
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                : "bg-muted text-muted-foreground")
            }
            aria-hidden
          >
            {step3Done ? <Check size={14} strokeWidth={2} /> : 3}
          </span>
          <div className="flex-1 min-w-0 flex items-center gap-4">
            <div className="flex-1 min-w-0">
              <p className="text-[13.5px] font-medium text-foreground">Activer le connecteur</p>
              <p className="text-[12px] text-muted-foreground mt-0.5 leading-relaxed">
                Une fois le lien et le token renseignés dans votre IA, autorisez la connexion ici.
              </p>
            </div>
            <Toggle
              label="Activer le connecteur"
              on={info.sseEnabled}
              disabled={!info.hasToken || !info.unlocked || busy}
              onClick={() => void handleToggleConnection()}
            />
          </div>
        </div>
      </Card>

      {canToggleInternal && (
        <Card className="p-0 overflow-hidden mt-4">
          <RowToggle
            icon={Bot}
            tone="zinc"
            title="Assistant Praxia intégré"
            description={internalAssistantDescription(aiStatus, providerName)}
            value={info.internalConnectorEnabled}
            locked={busy}
            last
            onToggle={() => void handleToggleInternal()}
          />
        </Card>
      )}

      <details className="rounded-lg border border-border px-4 py-3 text-[12px] text-muted-foreground">
        <summary className="cursor-pointer font-medium text-foreground list-none flex items-center gap-1.5">
          <ChevronRight size={14} strokeWidth={1.5} />
          Outil personnalisé ou configuration avancée
        </summary>
        <div className="mt-3 space-y-3 leading-relaxed pl-5">
          <p className="flex items-start gap-2">
            <Link2 size={14} strokeWidth={1.5} className="shrink-0 mt-0.5" />
            Pour un outil qui accepte un fichier de configuration JSON complet, générez d&apos;abord un
            token (étape 2), puis copiez le bloc ci-dessous.
          </p>
          {fullConfig ? (
            <>
              <pre className="text-[10.5px] bg-muted p-3 rounded-md overflow-x-auto max-h-40 whitespace-pre-wrap break-all">
                {fullConfig}
              </pre>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void copyText(fullConfig, "Configuration JSON copiée.")}
              >
                Copier la configuration JSON
              </Button>
            </>
          ) : (
            <p className="text-[11.5px]">
              Générez un token à l&apos;étape 2 pour afficher la configuration JSON ici.
            </p>
          )}
          {info.hasToken && info.tokenCreatedAt && (
            <p>
              Token créé le{" "}
              {new Date(info.tokenCreatedAt).toLocaleString("fr-FR", {
                dateStyle: "short",
                timeStyle: "short",
              })}
              {info.tokenFingerprint ? ` · ref. …${info.tokenFingerprint}` : null}
            </p>
          )}
        </div>
      </details>
    </Section2>
  );
}
