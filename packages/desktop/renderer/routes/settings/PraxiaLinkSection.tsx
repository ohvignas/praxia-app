import { useState, useEffect, type ReactNode } from "react";
import {
  Check,
  Copy,
  Link2,
  Lock,
  Monitor,
  RefreshCw,
  Server,
  ShieldCheck,
  Unplug,
  Wifi,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Section2 } from "@/components/settings/Section2";
import { RowToggle } from "@/components/settings/RowToggle";
import { StatusBadge } from "@/components/common/StatusBadge";
import { usePraxiaLink } from "@/hooks/usePraxiaLink";
import type { PraxiaLinkInfo } from "@/praxia-bridge.d";

const PAIR_ERROR_MESSAGES: Record<string, string> = {
  invalid_request: "Informations d'appairage invalides.",
  invalid_invite: "Code ou token d'invitation invalide ou expiré.",
  invalid_proof: "Licence incompatible avec l'hôte du cabinet.",
  host_not_enabled: "L'hôte du cabinet n'a pas activé Praxia Link.",
  host_license_unavailable: "L'hôte du cabinet n'a pas de licence active.",
  no_license: "Activez d'abord votre licence Praxia sur ce poste.",
  pair_failed: "Appairage impossible. Réessayez.",
  network: "Connexion impossible. Vérifiez l'URL et votre réseau.",
  locked: "Déverrouillez Praxia pour continuer.",
  cert_pin_mismatch: "Empreinte du poste principal différente : appairage refusé.",
  invite_missing_fingerprint:
    "Cette invitation ne contient pas d'empreinte de sécurité. Régénérez l'invitation sur le poste principal.",
  invalid_invite_format: "Invitation illisible. Copiez-la à nouveau depuis le poste principal (code et empreinte).",
};

const DEVICE_STATUS_LABEL: Record<string, string> = {
  pending: "En attente",
  active: "Actif",
  revoked: "Révoqué",
};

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

function connectionBadge(info: PraxiaLinkInfo) {
  if (info.role === "host") {
    if (!info.unlocked) {
      return (
        <StatusBadge tone="muted" icon={Lock}>
          Verrouillé
        </StatusBadge>
      );
    }
    if (info.connectionStatus === "host_ready" && info.enabled) {
      return (
        <StatusBadge tone="success" icon={Check}>
          Hôte actif
        </StatusBadge>
      );
    }
    return <StatusBadge tone="muted">Hôte inactif</StatusBadge>;
  }
  if (info.role === "client") {
    if (info.connectionStatus === "connected") {
      return (
        <StatusBadge tone="success" icon={Check}>
          Connecté
        </StatusBadge>
      );
    }
    if (info.connectionStatus === "locked") {
      return (
        <StatusBadge tone="muted" icon={Lock}>
          Verrouillé
        </StatusBadge>
      );
    }
    return <StatusBadge tone="warning">Déconnecté</StatusBadge>;
  }
  return <StatusBadge tone="muted">Autonome</StatusBadge>;
}

function StandaloneView({
  onBecomeHost,
  onConnect,
}: {
  onBecomeHost: () => void;
  onConnect: () => void;
}) {
  return (
    <Card className="p-0 overflow-hidden">
      <div className="px-5 py-4 flex items-center gap-4 border-b border-border">
        <span className="size-9 rounded-md grid place-items-center shrink-0 bg-muted text-muted-foreground">
          <Server size={16} strokeWidth={1.5} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[13.5px] font-medium text-foreground">Héberger le cabinet</p>
          <p className="text-[12px] text-muted-foreground mt-0.5">
            Centralisez données et IA sur ce Mac pour les autres postes du cabinet.
          </p>
        </div>
        <Button type="button" size="sm" onClick={onBecomeHost} data-testid="link-become-host">
          Devenir hôte
        </Button>
      </div>
      <div className="px-5 py-4 flex items-center gap-4">
        <span className="size-9 rounded-md grid place-items-center shrink-0 bg-muted text-muted-foreground">
          <Monitor size={16} strokeWidth={1.5} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-[13.5px] font-medium text-foreground">Rejoindre un cabinet</p>
          <p className="text-[12px] text-muted-foreground mt-0.5">
            Connectez ce poste à l&apos;hôte Praxia Link de votre cabinet.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onConnect} data-testid="link-connect-client">
          Se connecter
        </Button>
      </div>
    </Card>
  );
}

function HostView({
  info,
  devices,
  audit,
  busy,
  revealedInvite,
  onEnable,
  onDisable,
  onRegenerateInvite,
  onRevoke,
  onApprove,
  onToggleChannel,
  onCopy,
}: {
  info: PraxiaLinkInfo;
  devices: ReturnType<typeof usePraxiaLink>["devices"];
  audit: ReturnType<typeof usePraxiaLink>["audit"];
  busy: boolean;
  revealedInvite: { token: string; code: string; expiresAt: string } | null;
  onEnable: (input: { bindAddress: string; port: number; lan: boolean }) => void;
  onDisable: () => void;
  onRegenerateInvite: () => void;
  onRevoke: (id: string) => void;
  onApprove: (id: string) => void;
  onToggleChannel: (key: "tailscale" | "lan" | "strictApproval", value: boolean) => void;
  onCopy: (text: string, okMessage: string) => void;
}) {
  const enabled = info.enabled === true;
  const channels = info.channels ?? { tailscale: false, lan: true };
  const [bindAddress, setBindAddress] = useState(info.lanBindAddress ?? "");
  const [lanPort, setLanPort] = useState(info.lanPort ?? 8443);
  const [lanEnabled, setLanEnabled] = useState(Boolean(info.lanBindAddress));

  useEffect(() => {
    if (info.lanBindAddress) {
      setBindAddress((prev) => prev || info.lanBindAddress!);
      setLanEnabled(true);
    }
    if (info.lanPort) setLanPort(info.lanPort);
  }, [info.lanBindAddress, info.lanPort]);

  if (!enabled) {
    const lanUrl =
      bindAddress.trim() && lanPort > 0
        ? `https://${bindAddress.trim()}:${lanPort}`
        : null;

    return (
      <Card className="p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-border space-y-3">
          <p className="text-[12.5px] text-muted-foreground">
            Activez Praxia Link pour permettre aux autres postes du cabinet de se connecter à ce Mac
            sur le réseau local.
          </p>
          <div className="rounded-md border border-border overflow-hidden">
            <RowToggle
              icon={Wifi}
              tone="emerald"
              title="Réseau local du cabinet (LAN)"
              description="HTTPS avec certificat épinglé — aucune installation requise."
              value={lanEnabled}
              locked={busy || !info.unlocked}
              onToggle={() => setLanEnabled((v) => !v)}
            />
            <div className="px-4 py-3 space-y-3 border-t border-border bg-muted/30">
              <div className="space-y-1">
                <label htmlFor="link-host-lan-ip" className="text-[12px] font-medium">
                  Adresse IP locale
                </label>
                <input
                  id="link-host-lan-ip"
                  type="text"
                  value={bindAddress}
                  onChange={(e) => setBindAddress(e.target.value)}
                  placeholder="192.168.1.42"
                  disabled={busy || !info.unlocked || !lanEnabled}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
                />
                {!bindAddress.trim() && lanEnabled ? (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">
                    Aucune interface réseau détectée — saisissez l&apos;IP manuellement.
                  </p>
                ) : null}
              </div>
              <div className="space-y-1">
                <label htmlFor="link-host-lan-port" className="text-[12px] font-medium">
                  Port HTTPS
                </label>
                <input
                  id="link-host-lan-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={lanPort}
                  onChange={(e) => setLanPort(Number(e.target.value) || 8443)}
                  disabled={busy || !info.unlocked || !lanEnabled}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
                />
              </div>
              {lanUrl ? (
                <p className="text-[11px] text-muted-foreground">
                  URL à partager : <span className="font-mono">{lanUrl}</span>
                </p>
              ) : null}
            </div>
          </div>
        </div>
        <div className="px-5 py-4">
          <Button
            type="button"
            size="sm"
            disabled={busy || !info.unlocked}
            onClick={() =>
              onEnable({
                bindAddress: bindAddress.trim(),
                port: lanPort,
                lan: lanEnabled,
              })
            }
            data-testid="link-host-enable"
          >
            Activer l&apos;hôte
          </Button>
          {!info.unlocked && (
            <p className="text-[11.5px] text-amber-700 dark:text-amber-400 mt-2">
              Déverrouillez Praxia pour continuer.
            </p>
          )}
        </div>
      </Card>
    );
  }

  const inviteCode = revealedInvite?.code ?? info.inviteCode ?? "";
  const inviteExpires = revealedInvite?.expiresAt ?? info.inviteExpiresAt;

  return (
    <>
      <Card className="p-0 overflow-hidden">
        <SetupStep
          step={1}
          done={channels.lan}
          title="Canal de connexion"
          description="Les postes du cabinet se connectent via le réseau local (HTTPS + certificat épinglé)."
        >
          <div className="rounded-md border border-border overflow-hidden mt-1">
            <RowToggle
              icon={Wifi}
              tone="emerald"
              title="Réseau local (LAN)"
              description={
                info.lanBindAddress
                  ? `Actif · https://${info.lanBindAddress}:${info.lanPort ?? 8443}`
                  : "HTTPS sur le réseau du cabinet avec certificat épinglé."
              }
              value={channels.lan}
              locked={busy || !info.unlocked}
              onToggle={() => onToggleChannel("lan", !channels.lan)}
            />
          </div>
        </SetupStep>

        <SetupStep
          step={2}
          done={Boolean(inviteCode)}
          title="Invitation"
          description="Partagez le code et le token secret avec les postes à connecter (token affiché une seule fois)."
        >
          {info.invitation ? (
            <CopyField
              value={info.invitation}
              label="Code d'invitation avec empreinte (à saisir sur le poste)"
              onCopy={() => onCopy(info.invitation!, "Invitation copiée.")}
            />
          ) : inviteCode ? (
            <>
              <CopyField
                value={inviteCode}
                label="Code d'invitation (8 caractères)"
                onCopy={() => onCopy(inviteCode, "Code copié.")}
              />
              <p className="text-[11.5px] text-muted-foreground">
                Empreinte du certificat indisponible : activez le réseau local pour obtenir une invitation utilisable.
              </p>
            </>
          ) : null}
          {revealedInvite ? (
            <CopyField
              value={revealedInvite.token}
              label="Token secret (à copier maintenant)"
              onCopy={() => onCopy(revealedInvite.token, "Token copié.")}
            />
          ) : (
            <p className="text-[11.5px] text-muted-foreground">
              Token perdu ? Régénérez une invitation — l&apos;ancienne ne fonctionnera plus.
            </p>
          )}
          {inviteExpires ? (
            <p className="text-[11.5px] text-muted-foreground">
              Expire le{" "}
              {new Date(inviteExpires).toLocaleString("fr-FR", {
                dateStyle: "short",
                timeStyle: "short",
              })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || !info.unlocked}
              onClick={onRegenerateInvite}
              data-testid="link-regenerate-invite"
            >
              <RefreshCw strokeWidth={1.5} className="size-3.5" />
              Régénérer l&apos;invitation
            </Button>
          </div>
        </SetupStep>

        <div className="px-5 py-4 flex gap-4">
          <span className="size-7 rounded-full grid place-items-center shrink-0 bg-muted text-[12px] font-semibold text-muted-foreground">
            3
          </span>
          <div className="flex-1 min-w-0 space-y-2">
            <p className="text-[13.5px] font-medium text-foreground">Mode strict</p>
            <p className="text-[12px] text-muted-foreground leading-relaxed">
              Un poste qui se connecte avec le seul code court attend toujours votre approbation. Cet interrupteur étend l&apos;approbation manuelle à tous les nouveaux postes, même ceux munis du lien complet.
            </p>
            <RowToggle
              icon={ShieldCheck}
              tone="amber"
              title="Approbation manuelle"
              description=""
              value={info.strictApproval === true}
              locked={busy || !info.unlocked}
              last
              onToggle={() => onToggleChannel("strictApproval", info.strictApproval !== true)}
            />
          </div>
        </div>
      </Card>

      <Card className="p-0 overflow-hidden mt-4">
        <div className="px-5 py-3 border-b border-border">
          <p className="text-[13px] font-medium text-foreground">Postes appairés</p>
        </div>
        {devices.length === 0 ? (
          <p className="px-5 py-4 text-[12px] text-muted-foreground">Aucun poste connecté.</p>
        ) : (
          devices.map((device, index) => (
            <div
              key={device.id}
              className={
                "px-5 py-3 flex items-center gap-3 " +
                (index < devices.length - 1 ? "border-b border-border" : "")
              }
              data-testid={`link-device-${device.id}`}
            >
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-medium text-foreground truncate">{device.device_label}</p>
                <p className="text-[11px] text-muted-foreground">
                  {DEVICE_STATUS_LABEL[device.status] ?? device.status}
                  {device.last_seen_at
                    ? ` · vu ${new Date(device.last_seen_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}`
                    : null}
                </p>
              </div>
              {device.status === "pending" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => onApprove(device.id)}
                >
                  Approuver
                </Button>
              ) : null}
              {device.status !== "revoked" ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={busy}
                  onClick={() => onRevoke(device.id)}
                >
                  Révoquer
                </Button>
              ) : null}
            </div>
          ))
        )}
      </Card>

      <details className="rounded-lg border border-border px-4 py-3 text-[12px] text-muted-foreground mt-4">
        <summary className="cursor-pointer font-medium text-foreground list-none">
          Journal d&apos;audit ({audit.length} entrées)
        </summary>
        <ul className="mt-3 space-y-1.5 max-h-40 overflow-y-auto pl-1">
          {audit.length === 0 ? (
            <li>Aucun événement.</li>
          ) : (
            audit.map((entry) => (
              <li key={entry.id} className="font-mono text-[10.5px]">
                {new Date(entry.created_at).toLocaleString("fr-FR", {
                  dateStyle: "short",
                  timeStyle: "short",
                })}{" "}
                · {entry.event_type}
                {entry.device_id ? ` · ${entry.device_id}` : null}
                {entry.detail ? ` · ${entry.detail}` : null}
              </li>
            ))
          )}
        </ul>
      </details>

      <div className="mt-4">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="text-destructive hover:text-destructive"
          disabled={busy}
          onClick={onDisable}
          data-testid="link-host-disable"
        >
          <Unplug strokeWidth={1.5} className="size-3.5" />
          Désactiver l&apos;hôte
        </Button>
      </div>
    </>
  );
}

function ClientView({
  info,
  busy,
  onTest,
  onDisconnect,
}: {
  info: PraxiaLinkInfo;
  busy: boolean;
  onTest: () => void;
  onDisconnect: () => void;
}) {
  return (
    <Card className="p-0 overflow-hidden">
      <div className="px-5 py-4 border-b border-border space-y-1">
        <p className="text-[13px] font-medium text-foreground">{info.hostName ?? "Hôte du cabinet"}</p>
        {info.hostUrl ? (
          <p className="text-[11px] text-muted-foreground font-mono truncate">{info.hostUrl}</p>
        ) : null}
        {info.pairedAt ? (
          <p className="text-[11px] text-muted-foreground">
            Appairé le{" "}
            {new Date(info.pairedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
          </p>
        ) : null}
        {info.preferredChannel ? (
          <p className="text-[11px] text-muted-foreground">
            Canal : {info.preferredChannel === "auto" ? "automatique" : info.preferredChannel}
          </p>
        ) : null}
      </div>
      <div className="px-5 py-4 flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy || !info.unlocked} onClick={onTest} data-testid="link-test-connection">
          Tester la connexion
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="text-destructive hover:text-destructive"
          disabled={busy}
          onClick={onDisconnect}
          data-testid="link-disconnect"
        >
          Déconnecter
        </Button>
      </div>
      {!info.unlocked ? (
        <p className="px-5 pb-4 text-[11.5px] text-amber-700 dark:text-amber-400">
          Déverrouillez Praxia pour tester la connexion.
        </p>
      ) : null}
    </Card>
  );
}

function ClientConnectForm({
  busy,
  onPair,
}: {
  busy: boolean;
  onPair: (input: { hostUrl: string; inviteCode: string }) => void;
}) {
  const [hostUrl, setHostUrl] = useState("");
  const [inviteCode, setInviteCode] = useState("");

  return (
    <Card className="p-4 space-y-3" data-testid="link-client-connect-form">
      <p className="text-[13px] font-medium text-foreground">Connexion à l&apos;hôte</p>
      <div className="space-y-1">
        <label htmlFor="link-host-url" className="text-[12px] font-medium">
          URL hôte
        </label>
        <input
          id="link-host-url"
          type="url"
          value={hostUrl}
          onChange={(e) => setHostUrl(e.target.value)}
          placeholder="https://192.168.1.42:8443"
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        />
      </div>
      <div className="space-y-1">
        <label htmlFor="link-invite-code" className="text-[12px] font-medium">
          Code d&apos;appairage avec empreinte
        </label>
        <input
          id="link-invite-code"
          type="text"
          value={inviteCode}
          onChange={(e) => setInviteCode(e.target.value)}
          placeholder="AB12CD34.empreinte"
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono"
        />
      </div>
      <Button
        type="button"
        size="sm"
        disabled={busy}
        data-testid="link-pair-submit"
        onClick={() =>
          onPair({
            hostUrl: hostUrl.trim(),
            inviteCode: inviteCode.trim(),
          })
        }
      >
        Appairer ce poste
      </Button>
    </Card>
  );
}

export function PraxiaLinkSection() {
  const {
    info,
    loaded,
    devices,
    audit,
    refresh,
    hostEnable,
    hostDisable,
    pair,
    disconnect,
    testConnection,
    revokeDevice,
    approveDevice,
    regenerateInvite,
    setChannels,
  } = usePraxiaLink();

  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [revealedInvite, setRevealedInvite] = useState<{
    token: string;
    code: string;
    expiresAt: string;
  } | null>(null);
  const [standaloneMode, setStandaloneMode] = useState<"idle" | "host" | "client">("idle");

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
        title="Praxia Link"
        description="Centralisez le cabinet sur un Mac hôte ou connectez ce poste en client."
      >
        <Card className="px-5 py-4">
          <p className="text-[12.5px] text-muted-foreground">
            Praxia Link n&apos;est disponible que dans l&apos;application de bureau.
          </p>
        </Card>
      </Section2>
    );
  }

  const handleHostEnable = async (input: { bindAddress: string; port: number; lan: boolean }) => {
    setBusy(true);
    setNotice(null);
    const result = await hostEnable({
      ...(input.bindAddress ? { bindAddress: input.bindAddress } : {}),
      port: input.port,
      channels: { tailscale: false, lan: input.lan },
      strictApproval: true,
    });
    setBusy(false);
    if (!result.ok) {
      setNotice({
        type: "error",
        text: PAIR_ERROR_MESSAGES[result.reason] ?? "Impossible d'activer l'hôte.",
      });
      return;
    }
    if (result.warning === "no_lan_interface") {
      setNotice({
        type: "error",
        text: "Hôte activé sans LAN — aucune interface réseau locale détectée. Saisissez une adresse IP et réactivez le canal LAN.",
      });
    }
    setRevealedInvite({
      token: result.inviteToken,
      code: result.inviteCode,
      expiresAt: result.info.inviteExpiresAt ?? new Date().toISOString(),
    });
    refresh();
    if (result.warning !== "no_lan_interface") {
      setNotice({ type: "ok", text: "Hôte activé — copiez le token secret maintenant." });
    }
  };

  const handleHostDisable = async () => {
    setBusy(true);
    const result = await hostDisable();
    setRevealedInvite(null);
    setBusy(false);
    if (result.info.role === "standalone") setStandaloneMode("idle");
    refresh();
    setNotice({ type: "ok", text: "Hôte Praxia Link désactivé." });
  };

  const handleRegenerateInvite = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await regenerateInvite();
      setRevealedInvite({
        token: res.inviteToken,
        code: res.inviteCode,
        expiresAt: res.expiresAt,
      });
      setNotice({ type: "ok", text: "Nouvelle invitation générée." });
    } catch {
      setNotice({ type: "error", text: "Impossible de régénérer l'invitation." });
    }
    setBusy(false);
  };

  const handlePair = async (input: { hostUrl: string; inviteCode: string }) => {
    if (!input.hostUrl || !input.inviteCode) {
      setNotice({ type: "error", text: "Renseignez l'URL hôte et le code d'appairage avec son empreinte." });
      return;
    }
    setBusy(true);
    setNotice(null);
    const result = await pair(input);
    setBusy(false);
    if (!result.ok) {
      setNotice({
        type: "error",
        text: PAIR_ERROR_MESSAGES[result.reason] ?? "Appairage impossible. Réessayez.",
      });
      return;
    }
    setStandaloneMode("idle");
    refresh();
    setNotice({ type: "ok", text: "Poste connecté au cabinet." });
  };

  const handleTest = async () => {
    setBusy(true);
    setNotice(null);
    const result = await testConnection();
    setBusy(false);
    if (!result.ok) {
      setNotice({
        type: "error",
        text: PAIR_ERROR_MESSAGES[result.reason] ?? "Connexion à l'hôte impossible.",
      });
      return;
    }
    setNotice({ type: "ok", text: "Connexion à l'hôte vérifiée." });
  };

  const handleDisconnect = async () => {
    setBusy(true);
    await disconnect();
    setBusy(false);
    refresh();
    setNotice({ type: "ok", text: "Poste déconnecté du cabinet." });
  };

  const handleToggleChannel = async (
    key: "tailscale" | "lan" | "strictApproval",
    value: boolean,
  ) => {
    setBusy(true);
    try {
      await setChannels(
        key === "strictApproval"
          ? { strictApproval: value }
          : key === "tailscale"
            ? { tailscale: value }
            : { lan: value },
      );
      setNotice({ type: "ok", text: "Réglage enregistré." });
    } catch {
      setNotice({ type: "error", text: "Impossible de modifier le réglage." });
    }
    setBusy(false);
  };

  return (
    <Section2
      title="Praxia Link"
      description="Centralisez données et IA sur un Mac hôte, ou connectez ce poste au cabinet distant."
      right={connectionBadge(info)}
    >
      <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-3.5">
        <div className="flex items-start gap-2.5">
          <Link2 size={16} strokeWidth={1.5} className="text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
          <p className="text-[12px] text-blue-900/90 dark:text-blue-100/90 leading-relaxed">
            Les postes clients n&apos;embarquent ni base de données ni modèle IA : tout transite par
            l&apos;hôte via le réseau local du cabinet, avec appairage sécurisé par code.
          </p>
        </div>
      </div>

      {notice ? (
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
      ) : null}

      {info.role === "client" ? (
        <ClientView info={info} busy={busy} onTest={() => void handleTest()} onDisconnect={() => void handleDisconnect()} />
      ) : null}

      {info.role === "standalone" && standaloneMode === "idle" ? (
        <StandaloneView
          onBecomeHost={() => setStandaloneMode("host")}
          onConnect={() => setStandaloneMode("client")}
        />
      ) : null}

      {info.role === "standalone" && standaloneMode === "client" ? (
        <ClientConnectForm busy={busy} onPair={(input) => void handlePair(input)} />
      ) : null}

      {(info.role === "host" || (info.role === "standalone" && standaloneMode === "host")) ? (
        <HostView
          info={
            info.role === "host"
              ? info
              : { ...info, role: "host", enabled: false, connectionStatus: "host_disabled" }
          }
          devices={devices}
          audit={audit}
          busy={busy}
          revealedInvite={revealedInvite}
          onEnable={(input) => void handleHostEnable(input)}
          onDisable={() => void handleHostDisable()}
          onRegenerateInvite={() => void handleRegenerateInvite()}
          onRevoke={(id) => void revokeDevice(id)}
          onApprove={(id) => void approveDevice(id)}
          onToggleChannel={(key, value) => void handleToggleChannel(key, value)}
          onCopy={(text, msg) => void copyText(text, msg)}
        />
      ) : null}
    </Section2>
  );
}
