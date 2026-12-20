import { useEffect, useState } from "react";
import {
  Database,
  Folder,
  Sparkles,
  Cpu,
  HardDrive,
  FileText,
  Cloud,
  Lock,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  KeyRound,
  ArrowUpRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Section2 } from "@/components/settings/Section2";
import { useStorageInfo } from "@/hooks/useStorageInfo";
import { usePremium } from "@/hooks/usePremium";
import { installedModelsDescription, premiumOptionalNote, storagePremiumIntro } from "@/lib/ai-model-copy";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { useModels } from "@/hooks/useModels";
import { isInstalledModel } from "./ModelSection";
import { liensInertes } from "@/lib/liens-inertes";
import { formatBytes } from "../../../electron/format-units";

// Le prix et le paiement vivent côté portail (Stripe). Le desktop deep-linke
// vers le portail — il ne code jamais de prix en dur (single source of truth).
const PORTAL_PUBLIC_URL = "https://praxia.illith.com";

function openPortalPath(path: string): void {
  // Banc procès (liens inertes) : le portail ne s'ouvre pas.
  if (typeof window === "undefined" || liensInertes()) return;
  if (window.praxia?.openPortal) {
    void window.praxia.openPortal(path);
  } else {
    window.open(PORTAL_PUBLIC_URL + path, "_blank", "noopener,noreferrer");
  }
}

/**
 * Ligne « Modèles installés » : n'affiche comme installé que ce que l'Ollama local contient
 * VRAIMENT (GET /v1/models) — le choix enregistré (chat-model.json) ne prouve rien.
 * null = liste pas encore connue (rien d'affirmé). Renvoie l'état affiché après le nom.
 */
export function installedModelStatus(
  modelId: string | undefined,
  size: string,
  installedIds: readonly string[] | null,
  listError = false,
): string {
  if (!modelId) return size;
  if (listError) return "état inconnu";
  if (installedIds === null) return "vérification…";
  return isInstalledModel(modelId, installedIds) ? size : "non installé";
}

export function StorageSection() {
  const { loading, info, unavailable, chooseStorage } = useStorageInfo();
  const { status: aiStatus, data: aiView, providerName } = useAiModelSettings();
  // Même relance que le sélecteur de modèle : une 1re lecture vide ou en erreur (Ollama qui
  // démarre) ne laisse pas « vérification… » à l'écran pour toujours.
  const installed = useModels({ retryMs: 3000 });
  const listError = installed.error !== null;
  const installedIds =
    installed.loading || installed.error || installed.data.length === 0 ? null : installed.data.map((m) => m.id);
  const onlineModel =
    aiStatus === "online" && aiView
      ? (aiView.models.find((m) => m.id === aiView.modelId)?.label ?? aiView.modelId)
      : null;

  return (
    <>
      <LocalLocationSection
        loading={loading}
        unavailable={unavailable}
        info={info}
        chooseStorage={chooseStorage}
      />

      {info?.usage && (
        <Section2
          title="Espace utilisé sur ce Mac"
          description="Place réellement occupée par Praxia sur cet appareil."
        >
          <Card className="p-0 overflow-hidden">
            <UsageRow icon={HardDrive} label="Total Praxia" value={info.usage.totalLabel} strong />
            <UsageRow icon={Sparkles} label="Modèles d'IA locale" value={info.usage.modelsLabel} />
            <UsageRow
              icon={FileText}
              label="Affaires, pièces & base chiffrée"
              value={info.usage.dataLabel}
              last
            />
          </Card>
        </Section2>
      )}

      {typeof window !== "undefined" && typeof window.praxia?.getVaultStatus === "function" && (
        <CloudBackupSection />
      )}

      {info && (
        <Section2
          title="Modèles installés"
          description={installedModelsDescription(aiStatus, providerName)}
        >
          <Card className="p-0 overflow-hidden">
            <div className="px-5 py-4 flex items-center gap-4 border-b border-border">
              <span className="size-10 rounded-lg bg-muted text-foreground grid place-items-center shrink-0">
                <Sparkles size={16} strokeWidth={1.5} />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-[13.5px] font-medium text-foreground">Conversation</p>
                <p className="mt-0.5 font-mono text-xs text-muted-foreground" data-testid="storage-chat-model">
                  {onlineModel
                    ? `${onlineModel} · en ligne${providerName ? ` (${providerName})` : ""}`
                    : (
                      <>
                        <span>{info.modelName}</span> · {installedModelStatus(info.modelId, info.modelSize, installedIds, listError)}
                      </>
                    )}
                </p>
              </div>
            </div>
            <div className="px-5 py-4 flex items-center gap-4">
              <span className="size-10 rounded-lg bg-muted text-foreground grid place-items-center shrink-0">
                <Cpu size={16} strokeWidth={1.5} />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-[13.5px] font-medium text-foreground">
                  Recherche dans les pièces
                </p>
                <p className="mt-0.5 font-mono text-xs text-muted-foreground" data-testid="storage-embed-model">
                  <span>{info.embeddingName}</span> ·{" "}
                  {installedModelStatus(info.embeddingName, info.embeddingSize, installedIds, listError)}
                </p>
              </div>
            </div>
          </Card>
        </Section2>
      )}

      <PremiumOfferCard />
    </>
  );
}

// ── Emplacement local (toujours rendu, repli honnête hors app de bureau) ──────

function LocalLocationSection({
  loading,
  unavailable,
  info,
  chooseStorage,
}: {
  loading: boolean;
  unavailable: boolean;
  info: ReturnType<typeof useStorageInfo>["info"];
  chooseStorage: () => Promise<unknown> | void;
}) {
  return (
    <Section2
      title="Emplacement sur cet appareil"
      description="Où Praxia range les dossiers clients et les modèles d'IA locale."
    >
      <Card>
        <div className="px-5 py-4 flex items-center gap-4">
          <span className="size-10 rounded-lg bg-muted text-foreground grid place-items-center shrink-0">
            <Database size={16} strokeWidth={1.5} />
          </span>
          <div className="flex-1 min-w-0">
            {unavailable ? (
              <>
                <p className="text-[13.5px] font-medium text-foreground">
                  Emplacement non affiché ici
                </p>
                <p className="text-[11.5px] text-muted-foreground mt-0.5">
                  Disponible dans l'application Praxia installée sur votre Mac.
                </p>
              </>
            ) : loading || !info ? (
              <p className="text-[13px] text-muted-foreground">
                Lecture de l'emplacement de stockage…
              </p>
            ) : info.configured && info.dataRoot ? (
              <>
                <p className="text-[13.5px] font-medium text-foreground font-mono break-all">
                  {info.dataRoot}
                </p>
                <p className="text-[11.5px] text-muted-foreground mt-0.5">
                  Emplacement de stockage configuré pour ce Mac.
                </p>
              </>
            ) : (
              <>
                <p className="text-[13.5px] font-medium text-foreground">
                  Aucun emplacement configuré
                </p>
                <p className="text-[11.5px] text-muted-foreground mt-0.5">
                  Choisissez un dossier où Praxia rangera ses données. Espace requis :{" "}
                  {info.requiredSpace}.
                </p>
              </>
            )}
          </div>
          {!unavailable && info && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void chooseStorage()}
              className="shrink-0"
            >
              <Folder size={12} strokeWidth={1.5} />{" "}
              {info.configured ? "Changer d'emplacement" : "Choisir un emplacement"}
            </Button>
          )}
        </div>
      </Card>
    </Section2>
  );
}

// ── Offre Praxia Premium (toujours visible — propose coffre cloud + IA) ───────

function PremiumOfferCard() {
  const { premium, loading } = usePremium();
  const { status: aiStatus, providerName } = useAiModelSettings();

  if (premium) {
    return (
      <Section2
        title="Praxia Premium"
        description="Votre cabinet bénéficie du stockage cloud chiffré et de l'IA souveraine."
        right={
          <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11.5px] font-medium">
            <CheckCircle2 size={12} strokeWidth={1.5} /> Premium actif
          </span>
        }
      >
        <Card>
          <div className="px-5 py-4 flex items-start gap-4">
            <span className="size-10 rounded-lg bg-primary text-primary-foreground grid place-items-center shrink-0">
              <ShieldCheck size={16} strokeWidth={1.5} />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-[13.5px] font-medium text-foreground">
                Coffre cloud chiffré et IA souveraine inclus
              </p>
              <p className="text-[12px] text-muted-foreground mt-1 leading-relaxed">
                Sauvegardez vos affaires ci-dessous. Activez l'IA premium dans Réglages › Modèle IA.
                Vous seul détenez la clé de déchiffrement.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openPortalPath("/compte")}
                className="mt-3"
              >
                Gérer l'abonnement <ArrowUpRight size={12} strokeWidth={1.5} />
              </Button>
            </div>
          </div>
        </Card>
      </Section2>
    );
  }

  // Standard (ou en cours de chargement) → proposition d'upgrade.
  // Le checkout Stripe vit côté portail ; le desktop demande l'URL (Bearer
  // licence) puis l'ouvre dans le navigateur. Sans pont natif (ou en cas
  // d'échec), on retombe sur le deep-link portail — le bouton n'est jamais inerte.
  const handleUpgrade = async () => {
    const bridge = typeof window !== "undefined" ? window.praxia : undefined;
    if (bridge?.startPremiumCheckout) {
      const r = await bridge.startPremiumCheckout();
      if (r.ok) return;
    }
    openPortalPath("/compte");
  };

  return (
    <Section2
      title="Praxia Premium"
      description="Passez au cloud chiffré et à l'IA souveraine, sans compromettre le secret professionnel."
    >
      <Card className="overflow-hidden">
        <div className="px-5 pt-5 pb-4 border-b border-border">
          <p className="text-[14px] font-semibold text-foreground">
            Vos dossiers en sécurité, partout. Une IA bien plus puissante.
          </p>
          <p className="text-[12.5px] text-muted-foreground mt-1 leading-relaxed max-w-[560px]">
            {storagePremiumIntro(aiStatus, providerName)}
          </p>
        </div>

        <div className="divide-y divide-border">
          <OfferRow
            icon={Cloud}
            title="Coffre cloud chiffré (1 To inclus)"
            body="Sauvegarde et restauration de toutes vos affaires. Chiffrement de bout en bout : illisible pour nous, même en cas de piratage."
          />
          <OfferRow
            icon={Sparkles}
            title="IA premium souveraine"
            body="Un modèle bien plus puissant que l'IA locale, hébergé en Europe. Vos données sont pseudonymisées avant tout envoi."
          />
          <OfferRow
            icon={KeyRound}
            title="Vous seul détenez la clé"
            body="Hébergement UE, zéro entraînement sur vos données, consentement révocable à tout moment. Conforme au secret professionnel."
          />
        </div>

        <div className="px-5 py-4 flex items-center gap-3 bg-muted/50">
          <Button
            type="button"
            onClick={() => void handleUpgrade()}
            disabled={loading}
            className="disabled:pointer-events-none"
          >
            Mettre à niveau <ArrowUpRight size={14} strokeWidth={1.5} />
          </Button>
          <span className="text-[11.5px] text-muted-foreground">
            Sans engagement · résiliable à tout moment · paiement sécurisé
          </span>
        </div>
        <p className="px-5 pb-4 bg-muted/50 text-[12px] text-muted-foreground">
          {premiumOptionalNote(aiStatus, providerName)}
        </p>
      </Card>
    </Section2>
  );
}

function OfferRow({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof Cloud;
  title: string;
  body: string;
}) {
  return (
    <div className="px-5 py-3.5 flex items-start gap-4">
      <span className="size-9 rounded-md bg-muted text-foreground grid place-items-center shrink-0">
        <Icon size={15} strokeWidth={1.5} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[13px] font-medium text-foreground">{title}</p>
        <p className="text-[12px] text-muted-foreground mt-0.5 leading-relaxed">{body}</p>
      </div>
    </div>
  );
}

// ── Cloud backup section ─────────────────────────────────────────────────────

type VaultStatus =
  | { available: true; chunkCount: number; totalBytes: number; updatedAt: string | null }
  | { available: false; reason: string };

/** Motif d'échec de la sauvegarde chiffrée (codes du processus principal), dit à l'avocat. */
export function vaultFailureReason(reason: string): string {
  switch (reason) {
    case "not_premium":
      return "la sauvegarde chiffrée fait partie de l'offre Premium.";
    case "no_license":
      return "aucune licence Praxia n'est enregistrée sur ce poste.";
    case "no_storage":
      return "l'espace de sauvegarde n'est pas encore prêt sur ce poste.";
    case "locked":
      return "Praxia est verrouillé. Déverrouillez l'application, puis réessayez.";
    case "empty_backup":
      return "aucune sauvegarde n'a été trouvée.";
    case "invalid_backup":
      return "la sauvegarde trouvée est illisible ou endommagée.";
    default:
      return "réessayez dans un instant.";
  }
}

function CloudBackupSection() {
  const { premium, loading: premiumLoading } = usePremium();
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [backupRunning, setBackupRunning] = useState(false);
  const [backupResult, setBackupResult] = useState<string | null>(null);
  const [restoreStep, setRestoreStep] = useState<"idle" | "confirm">("idle");
  const [restoreRunning, setRestoreRunning] = useState(false);
  const [restoreResult, setRestoreResult] = useState<string | null>(null);

  const loadStatus = () => {
    const bridge = window.praxia;
    if (!bridge?.getVaultStatus) return;
    setStatusLoading(true);
    bridge
      .getVaultStatus()
      .then((s) => setStatus(s))
      .catch(() => setStatus(null))
      .finally(() => setStatusLoading(false));
  };

  useEffect(() => {
    if (premium) loadStatus();
    else setStatusLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [premium]);

  const handleBackup = async () => {
    const bridge = window.praxia;
    if (!bridge?.vaultBackup) return;
    setBackupRunning(true);
    setBackupResult(null);
    try {
      const res = await bridge.vaultBackup();
      if (res.ok) {
        setBackupResult(`Sauvegarde réussie : ${res.chunkCount} blocs chiffrés.`);
        loadStatus();
      } else {
        setBackupResult(`La sauvegarde n'a pas abouti : ${vaultFailureReason(res.reason)}`);
      }
    } catch (e) {
      setBackupResult("Erreur inattendue lors de la sauvegarde.");
    } finally {
      setBackupRunning(false);
    }
  };

  const handleRestoreClick = () => {
    if (restoreStep === "idle") {
      setRestoreStep("confirm");
      setRestoreResult(null);
    }
  };

  const handleRestoreConfirm = async () => {
    const bridge = window.praxia;
    if (!bridge?.vaultRestore) return;
    setRestoreRunning(true);
    setRestoreResult(null);
    try {
      const res = await bridge.vaultRestore();
      if (res.ok) {
        setRestoreResult(
          res.backupKept
            ? "Restauration réussie. Une copie de secours locale (.bak) a été conservée."
            : "Restauration réussie.",
        );
      } else {
        setRestoreResult(`La restauration n'a pas abouti : ${vaultFailureReason(res.reason)}`);
      }
    } catch (e) {
      setRestoreResult("Erreur inattendue lors de la restauration.");
    } finally {
      setRestoreRunning(false);
      setRestoreStep("idle");
    }
  };

  // L'offre standard est portée par PremiumOfferCard. Ici on n'affiche que les
  // contrôles réels, réservés au premium.
  if (premiumLoading || !premium) return null;

  return (
    <Section2
      title="Sauvegarde cloud chiffrée"
      description="Vos données chiffrées côté client, sauvegardées sur nos serveurs. Vous seul détenez la clé."
    >
      <Card className="p-0 overflow-hidden">
        {/* Status row */}
        <div className="px-5 py-4 flex items-center gap-4 border-b border-border">
          <span className="size-10 rounded-lg bg-muted text-foreground grid place-items-center shrink-0">
            <Cloud size={16} strokeWidth={1.5} />
          </span>
          <div className="flex-1 min-w-0">
            {statusLoading ? (
              <p className="text-[13px] text-muted-foreground">Chargement du statut…</p>
            ) : status?.available ? (
              <>
                <p className="text-[13.5px] font-medium text-foreground">
                  Dernière sauvegarde :{" "}
                  {status.updatedAt
                    ? new Date(status.updatedAt).toLocaleString("fr-FR", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "Jamais"}
                </p>
                <p className="text-[11.5px] text-muted-foreground mt-0.5">
                  {formatBytes(status.totalBytes)} · {status.chunkCount} blocs chiffrés
                </p>
              </>
            ) : (
              <>
                <p className="text-[13.5px] font-medium text-foreground">
                  Sauvegarde cloud indisponible
                </p>
                <p className="text-[11.5px] text-muted-foreground mt-0.5">
                  {status?.reason ?? "Raison inconnue"}
                </p>
              </>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="px-5 py-4 flex flex-col gap-3">
          {/* Backup */}
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleBackup()}
              disabled={backupRunning || restoreRunning}
              className="disabled:pointer-events-none"
            >
              {backupRunning ? (
                <>
                  <Loader2 size={12} strokeWidth={1.5} className="animate-spin" /> En cours…
                </>
              ) : (
                <>
                  <Cloud size={12} strokeWidth={1.5} /> Sauvegarder maintenant
                </>
              )}
            </Button>
            {backupResult && (
              <span className="text-[12px] text-muted-foreground">{backupResult}</span>
            )}
          </div>

          {/* Restore — 2-step */}
          <div className="flex flex-col gap-2">
            {restoreStep === "idle" ? (
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRestoreClick}
                  disabled={backupRunning || restoreRunning}
                  className="disabled:pointer-events-none"
                >
                  <AlertTriangle size={12} strokeWidth={1.5} /> Restaurer
                </Button>
                {restoreResult && (
                  <span className="text-[12px] text-muted-foreground">
                    {restoreResult}
                  </span>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3">
                <p className="text-[12.5px] text-amber-800 dark:text-amber-300 leading-relaxed">
                  <strong>Attention :</strong> Ceci remplacera vos affaires locales par la dernière
                  sauvegarde cloud. Une copie de secours locale (.bak) est conservée.
                </p>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRestoreConfirm()}
                    disabled={restoreRunning}
                    className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md bg-amber-600 text-white text-[12.5px] hover:bg-amber-700 disabled:opacity-50 disabled:pointer-events-none"
                  >
                    {restoreRunning ? (
                      <>
                        <Loader2 size={12} strokeWidth={1.5} className="animate-spin" />{" "}
                        Restauration…
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={12} strokeWidth={1.5} /> Confirmer la restauration
                      </>
                    )}
                  </button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRestoreStep("idle")}
                    disabled={restoreRunning}
                    className="disabled:pointer-events-none"
                  >
                    Annuler
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </Card>
    </Section2>
  );
}

// ── UsageRow ─────────────────────────────────────────────────────────────────

function UsageRow({
  icon: Icon,
  label,
  value,
  strong,
  last,
}: {
  icon: typeof Database;
  label: string;
  value: string;
  strong?: boolean;
  last?: boolean;
}) {
  return (
    <div
      className={
        "px-5 py-4 flex items-center gap-4 " +
        (last ? "" : "border-b border-border")
      }
    >
      <span className="size-9 rounded-md grid place-items-center shrink-0 bg-muted text-muted-foreground">
        <Icon size={16} strokeWidth={1.5} />
      </span>
      <span className="flex-1 text-[13px] text-foreground">{label}</span>
      <span
        className={
          "tabular-nums " +
          (strong
            ? "text-[14px] font-semibold text-foreground"
            : "text-[13px] text-muted-foreground")
        }
      >
        {value}
      </span>
    </div>
  );
}
