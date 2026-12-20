import { HardDrive, Loader2, ShieldCheck, TriangleAlert, Info, CloudOff } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { StorageHealth } from "../../../praxia-bridge.d";
import { formatBytes } from "../../../../electron/format-units";
import { checkStorageSpace, type StorageRequirement } from "../../../../electron/storage-requirement";
import { STORAGE_COPY } from "../onboarding-copy";

/** Contrôle d'espace partagé par la carte et le bouton « Suivant » (même calcul que le processus principal). */
export function storageSpaceCheck(health: StorageHealth, requirement: StorageRequirement) {
  return checkStorageSpace(requirement, {
    dataFreeBytes: health.freeBytes,
    homeFreeBytes: health.homeFreeBytes,
    sameVolume: health.sameVolumeAsHome,
  });
}

/**
 * Carte santé de l'emplacement de stockage (step Stockage) : espace disponible,
 * warnings sécurité (cloud-sync, FileVault, volume externe) et rappel chiffrement.
 * Le warning cloud-sync exige la coche « Je comprends le risque », rendue dans le pied fixe de l'accueil.
 */
export function StorageHealthCard({
  health,
  requirement,
  loading,
}: {
  health: StorageHealth | null;
  /** Espace nécessaire selon les choix de l'accueil (modèle en ligne ou sur ce Mac). */
  requirement: StorageRequirement;
  loading: boolean;
}) {
  if (loading) {
    return (
      <Card>
        <CardContent className="p-4">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
            Analyse de l&apos;emplacement…
          </p>
        </CardContent>
      </Card>
    );
  }

  if (!health) return null;

  const cloudWarning = health.warnings.find((w) => w.kind === "cloud-sync");
  const fileVaultWarning = health.warnings.find((w) => w.kind === "filevault-off");
  const externalWarning = health.warnings.find((w) => w.kind === "external-volume");
  const check = storageSpaceCheck(health, requirement);
  const splitByVolume = health.sameVolumeAsHome === false;

  return (
    <Card>
      <CardContent className="space-y-2 px-4 py-3">
        <div className="space-y-1">
          {/* Disponible et nécessaire sur la même ligne de titre : la carte tient à 1024×700. */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm">
            <p className="font-medium">{STORAGE_COPY.requiredTitle}</p>
            <span className="flex items-center gap-2">
              <HardDrive className="size-4 text-muted-foreground" strokeWidth={1.5} />
              <span className="font-medium">{STORAGE_COPY.available(health.freeBytes)}</span>
            </span>
          </div>
          <ul className="space-y-0.5 text-xs">
            {requirement.items.map((item) => {
              const online =
                (item.key === "chat-model" && requirement.chatModel === "online") ||
                (item.key === "library" && requirement.library === "online");
              return (
                <li key={item.key} className="flex items-baseline gap-2">
                  <span className="flex-1 text-muted-foreground">{STORAGE_COPY.items[item.key]}</span>
                  <span className="tabular-nums">
                    {online
                      ? STORAGE_COPY.onlineNothing
                      : item.key === "chat-model" && requirement.chatModel === "skipped"
                        ? STORAGE_COPY.modelSkippedNothing
                        : item.key === "chat-model" && item.bytes === 0
                          ? "taille en cours de calcul"
                          : formatBytes(item.bytes, { round: "up" })}
                  </span>
                </li>
              );
            })}
          </ul>
          <ul className="space-y-0.5 border-t border-border pt-1 text-sm">
            {splitByVolume ? (
              (["data", "home"] as const).map((volume) => (
                <li key={volume} className="flex items-baseline gap-2">
                  <span className="flex-1 font-medium">{STORAGE_COPY.volumes[volume]}</span>
                  <span className="tabular-nums">{STORAGE_COPY.needed(requirement.byVolume[volume])}</span>
                </li>
              ))
            ) : (
              <li className="flex items-baseline gap-2">
                <span className="flex-1 font-medium">{STORAGE_COPY.totalOneDisk}</span>
                <span className="tabular-nums">{STORAGE_COPY.needed(requirement.totalBytes)}</span>
              </li>
            )}
          </ul>
        </div>

        {!check.ok ? (
          <p className="flex items-start gap-2 text-sm font-medium text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
            <span>{STORAGE_COPY.insufficient(check.volume, check.availableBytes, check.requiredBytes)}</span>
          </p>
        ) : null}

        {cloudWarning ? (
          <p className="flex items-start gap-2 text-sm text-destructive">
            <CloudOff className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
            <span>
              {cloudWarning.detail} Fortement déconseillé (secret professionnel).
            </span>
          </p>
        ) : null}

        {fileVaultWarning ? (
          <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-2 py-1.5 text-sm text-foreground">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.5} aria-hidden />
            <span>
              {fileVaultWarning.detail} En cas de vol, vos données sont lisibles. Activez FileVault
              dans Réglages Système → Confidentialité et sécurité.
            </span>
          </p>
        ) : null}

        {externalWarning ? (
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
            <span>{externalWarning.detail}</span>
          </p>
        ) : null}

        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.5} />
          <span>
            Quoi qu&apos;il arrive, Praxia chiffre tout au repos (AES-256) : base, index de
            recherche, documents et pièces.
          </span>
        </p>
      </CardContent>
    </Card>
  );
}
