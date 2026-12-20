import { useState } from "react";
import { Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/common/StatusBadge";
import { updateClient, type ClientDto, type ClientKycRisk } from "@/lib/api/clients";
import { todayLocal } from "@/lib/dates/local-day";
import { formatDateFr } from "@/lib/format-date-fr";
import { FieldError } from "@/components/ui/field-feedback";

const ID_TYPES_COMMON = ["Carte nationale d'identité", "Passeport", "Titre de séjour"] as const;
const KBIS = "Extrait Kbis";
const RISKS: ReadonlyArray<{ id: ClientKycRisk; label: string }> = [
  { id: "faible", label: "Faible" },
  { id: "normal", label: "Normal" },
  { id: "eleve", label: "Élevé" },
];

export interface ClientIdentificationCardProps {
  client: ClientDto;
  /** Nom proposé dans « Vérifié par » tant que le champ n'a pas été renseigné. */
  defaultVerifiedBy?: string | undefined;
  /** Appelé après un enregistrement réussi (le parent relit le client). */
  onSaved?: () => void;
}

export function ClientIdentificationCard({ client, defaultVerifiedBy, onSaved }: ClientIdentificationCardProps) {
  const isCompany = client.kind === "company";
  const idTypes: readonly string[] = isCompany ? [...ID_TYPES_COMMON, KBIS] : ID_TYPES_COMMON;

  const [saved, setSaved] = useState(client);
  const [idType, setIdType] = useState(client.kyc_id_type ?? "");
  const [otherMode, setOtherMode] = useState(
    Boolean(client.kyc_id_type) && !idTypes.includes(client.kyc_id_type ?? ""),
  );
  const [idReference, setIdReference] = useState(client.kyc_id_reference ?? "");
  const [verifiedAt, setVerifiedAt] = useState(client.kyc_verified_at ?? "");
  // null = champ non touché : on affiche l'enregistré ; le nom du profil n'est proposé que
  // sur une fiche encore jamais vérifiée (ni nom, ni date), jamais sur une fiche déjà vérifiée.
  const [verifiedByEdit, setVerifiedByEdit] = useState<string | null>(null);
  const [owner, setOwner] = useState(client.kyc_beneficial_owner ?? "");
  const [risk, setRisk] = useState<ClientKycRisk | null>(client.kyc_risk);
  const [notes, setNotes] = useState(client.kyc_notes ?? "");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<"idle" | "saved" | "failed">("idle");

  const neverVerified = client.kyc_verified_by === null && client.kyc_verified_at === null;
  const verifiedBy = verifiedByEdit ?? client.kyc_verified_by ?? (neverVerified ? (defaultVerifiedBy ?? "") : "");
  const touch = () => setStatus("idle");
  const today = todayLocal();
  // Les dates `YYYY-MM-DD` se comparent comme du texte.
  const futureDate = verifiedAt !== "" && verifiedAt > today;
  const [showDateError, setShowDateError] = useState(false);

  async function save() {
    if (saving) return;
    if (futureDate) {
      setShowDateError(true);
      return;
    }
    setSaving(true);
    setStatus("idle");
    try {
      const updated = await updateClient(client.id, {
        kyc_id_type: idType,
        kyc_id_reference: idReference,
        kyc_verified_at: verifiedAt,
        // Un nom sans date affirmerait une vérification qui n'a pas eu lieu.
        kyc_verified_by: verifiedAt ? verifiedBy : null,
        ...(isCompany ? { kyc_beneficial_owner: owner } : {}),
        kyc_risk: risk,
        kyc_notes: notes,
      });
      setSaved(updated);
      setStatus("saved");
      onSaved?.();
    } catch {
      setStatus("failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-medium text-foreground">Identification du client</h3>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">Pièces vérifiées pour identifier votre client.</p>
        </div>
        {saved.kyc_verified_at ? (
          <StatusBadge tone="success" icon={ShieldCheck}>
            Identité vérifiée le {formatDateFr(saved.kyc_verified_at)}
          </StatusBadge>
        ) : (
          <StatusBadge tone="warning" icon={ShieldAlert}>
            Identité à vérifier
          </StatusBadge>
        )}
      </div>

      {/* noValidate : le refus d'une date future s'affiche en français sous le champ. */}
      <form
        className="mt-4 space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="space-y-1.5">
          <span id="kyc-id-type-label" className="text-[13px] font-medium text-foreground">
            Pièce d'identité
          </span>
          <div role="group" aria-labelledby="kyc-id-type-label" className="flex flex-wrap gap-2">
            {idTypes.map((t) => (
              <Button
                key={t}
                type="button"
                variant={!otherMode && idType === t ? "default" : "outline"}
                aria-pressed={!otherMode && idType === t}
                onClick={() => {
                  setOtherMode(false);
                  setIdType(t);
                  touch();
                }}
              >
                {t}
              </Button>
            ))}
            <Button
              type="button"
              variant={otherMode ? "default" : "outline"}
              aria-pressed={otherMode}
              onClick={() => {
                if (!otherMode) setIdType("");
                setOtherMode(true);
                touch();
              }}
            >
              Autre
            </Button>
          </div>
          {otherMode && (
            <div className="space-y-1.5">
              <Label htmlFor="kyc-id-type-other">Type de pièce (précisez)</Label>
              <Input
                id="kyc-id-type-other"
                value={idType}
                maxLength={80}
                onChange={(e) => {
                  setIdType(e.target.value);
                  touch();
                }}
              />
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="kyc-id-reference">Référence de la pièce</Label>
            <Input
              id="kyc-id-reference"
              value={idReference}
              maxLength={120}
              onChange={(e) => {
                setIdReference(e.target.value);
                touch();
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="kyc-verified-at">Date de vérification</Label>
            <div className="flex gap-2">
              <Input
                id="kyc-verified-at"
                type="date"
                max={today}
                value={verifiedAt}
                aria-invalid={showDateError && futureDate ? true : undefined}
                aria-describedby={showDateError && futureDate ? "kyc-verified-at-error" : undefined}
                onChange={(e) => {
                  setVerifiedAt(e.target.value);
                  setShowDateError(false);
                  touch();
                }}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setVerifiedAt(todayLocal());
                  touch();
                }}
              >
                Aujourd'hui
              </Button>
            </div>
            {showDateError && futureDate && (
              <FieldError id="kyc-verified-at-error">
                La date de vérification ne peut pas être postérieure à aujourd'hui.
              </FieldError>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="kyc-verified-by">Vérifié par</Label>
            <Input
              id="kyc-verified-by"
              value={verifiedBy}
              maxLength={120}
              onChange={(e) => {
                setVerifiedByEdit(e.target.value);
                touch();
              }}
            />
          </div>
          {isCompany && (
            <div className="space-y-1.5">
              <Label htmlFor="kyc-owner">Bénéficiaire effectif</Label>
              <Input
                id="kyc-owner"
                value={owner}
                maxLength={300}
                onChange={(e) => {
                  setOwner(e.target.value);
                  touch();
                }}
              />
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <span id="kyc-risk-label" className="text-[13px] font-medium text-foreground">
            Niveau de risque
          </span>
          <div role="group" aria-labelledby="kyc-risk-label" className="flex flex-wrap gap-2">
            {RISKS.map((r) => (
              <Button
                key={r.id}
                type="button"
                variant={risk === r.id ? "default" : "outline"}
                aria-pressed={risk === r.id}
                onClick={() => {
                  setRisk(risk === r.id ? null : r.id);
                  touch();
                }}
              >
                {r.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="kyc-notes">Notes d'identification</Label>
          <Textarea
            id="kyc-notes"
            rows={3}
            value={notes}
            maxLength={2000}
            onChange={(e) => {
              setNotes(e.target.value);
              touch();
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={saving}>
            {saving && <Loader2 size={14} strokeWidth={1.5} className="animate-spin" />}
            Enregistrer
          </Button>
          {status === "saved" && (
            <p role="status" className="text-[13px] text-muted-foreground">
              Enregistré
            </p>
          )}
          {status === "failed" && (
            <p role="alert" className="text-[13px] text-destructive">
              L'identification n'a pas pu être enregistrée. Réessayez.
            </p>
          )}
        </div>
      </form>
    </Card>
  );
}
