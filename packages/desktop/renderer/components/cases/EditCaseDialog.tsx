import { useCallback, useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldError, RequiredMark } from "@/components/ui/field-feedback";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "react-router-dom";
import { updateCase, type CaseClientRole } from "@/lib/api/cases";
import { ClientRoleField } from "@/components/cases/ClientRoleField";
import { FRENCH_COURT_PREFIXES } from "@/lib/cases/french-courts";
import { emitCasesChanged } from "@/lib/cases/cases-events";

import { JURISDICTIONS, onlineJurisdictions } from "@/lib/legal-api-status";
import { JURISDICTION_LABELS } from "@/hooks/useLegalKnowledge";
import { messageUtilisateur } from "@/lib/api/user-message";
import { useDiscardGuard } from "@/hooks/useDiscardGuard";

/**
 * Droits proposés : ceux que la bibliothèque juridique sert (France aujourd'hui). Un droit déjà enregistré hors de
 * cette liste reste proposé, pour ne pas l'effacer en silence à l'enregistrement.
 */
function jurisdictionOptions(current: string): Array<{ id: string; label: string }> {
  const options = onlineJurisdictions().map((j) => ({ id: j.id, label: j.label }));
  if (current !== "" && !options.some((o) => o.id === current)) {
    const known =
      JURISDICTIONS.find((j) => j.id === current)?.label ??
      (JURISDICTION_LABELS as Record<string, string | undefined>)[current];
    options.push({ id: current, label: known ?? current });
  }
  return options;
}

const MATTER_MAX = 255;

export interface EditCaseInitial {
  id: string;
  ref: string;
  client: string;
  /** Fiche client rattachée : lien direct depuis la fenêtre. */
  client_id?: string | null | undefined;
  matter: string;
  jurisdiction?: string | undefined;
  client_role?: CaseClientRole | undefined;
  opposing_party?: string | undefined;
  opposing_counsel?: string | undefined;
  court?: string | undefined;
}

export interface EditCaseDialogProps {
  open: boolean;
  initial: EditCaseInitial;
  onClose: () => void;
  /** Called after a case is successfully saved (e.g. to refresh a detail view). */
  onSaved?: () => void;
}

export function EditCaseDialog({ open, initial, onClose, onSaved }: EditCaseDialogProps) {
  const [reference, setReference] = useState(initial.ref);
  const [clientName, setClientName] = useState(initial.client);
  const [matter, setMatter] = useState(initial.matter);
  // Affaire sans droit applicable : le champ reste « Non défini ». On ne présélectionne aucun pays : enregistrer
  // une autre modification ne doit pas attribuer un droit que l'avocat n'a pas choisi.
  const [jurisdiction, setJurisdiction] = useState<string>(initial.jurisdiction || "");
  const [clientRole, setClientRole] = useState<CaseClientRole | null>(initial.client_role ?? null);
  const [opposingParty, setOpposingParty] = useState(initial.opposing_party ?? "");
  const [opposingCounsel, setOpposingCounsel] = useState(initial.opposing_counsel ?? "");
  const [court, setCourt] = useState(initial.court ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ reference?: string | undefined; client?: string | undefined }>({});

  const resetToInitial = useCallback(() => {
    setReference(initial.ref);
    setClientName(initial.client);
    setMatter(initial.matter);
    setJurisdiction(initial.jurisdiction || "");
    setClientRole(initial.client_role ?? null);
    setOpposingParty(initial.opposing_party ?? "");
    setCourt(initial.court ?? "");
    setOpposingCounsel(initial.opposing_counsel ?? "");
    setError(null);
    setFieldErrors({});
  }, [
    initial.ref,
    initial.client,
    initial.matter,
    initial.jurisdiction,
    initial.client_role,
    initial.opposing_party,
    initial.court,
    initial.opposing_counsel,
  ]);
  // Changer d'affaire (autre id) remet aussi le formulaire à zéro.
  useEffect(resetToInitial, [resetToInitial, initial.id]);

  // Saisie modifiée : Échap, clic à côté ou « Annuler » demandent confirmation ; abandonner revient aux valeurs de l'affaire.
  const dirty =
    reference !== initial.ref ||
    clientName !== initial.client ||
    matter !== initial.matter ||
    jurisdiction !== (initial.jurisdiction || "") ||
    clientRole !== (initial.client_role ?? null) ||
    opposingParty !== (initial.opposing_party ?? "") ||
    court !== (initial.court ?? "") ||
    opposingCounsel !== (initial.opposing_counsel ?? "");
  const discard = useCallback(() => {
    resetToInitial();
    onClose();
  }, [resetToInitial, onClose]);
  const { requestClose, discardDialog } = useDiscardGuard(dirty, discard);

  function close() {
    if (submitting) return;
    requestClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const ref = reference.trim();
    const client = clientName.trim();
    const mat = matter.trim();
    const errors: { reference?: string; client?: string } = {};
    if (!ref) errors.reference = "La référence est obligatoire.";
    if (!client) errors.client = "Le client est obligatoire.";
    setFieldErrors(errors);
    if (errors.reference || errors.client) return;
    setSubmitting(true);
    setError(null);
    // N'envoyer les champs adverses que s'ils ont changé : un appelant qui ne
    // connaît pas la valeur ne doit pas l'effacer en base.
    const changed = (value: string, before: string | undefined) => value.trim() !== (before ?? "").trim();
    try {
      await updateCase(initial.id, {
        reference: ref,
        client_name: client,
        matter: mat,
        // Envoyé seulement si l'avocat l'a changé : une liste périmée ou un appelant qui ne connaît pas le droit
        // de l'affaire ne doit jamais l'effacer, et aucun droit n'est attribué sans choix.
        ...(jurisdiction !== (initial.jurisdiction ?? "") ? { jurisdiction_id: jurisdiction === "" ? null : jurisdiction } : {}),
        ...(clientRole ? { client_role: clientRole } : {}),
        ...(changed(opposingParty, initial.opposing_party) ? { opposing_party: opposingParty.trim() || null } : {}),
        ...(changed(court, initial.court) ? { court: court.trim() || null } : {}),
        ...(changed(opposingCounsel, initial.opposing_counsel)
          ? { opposing_counsel: opposingCounsel.trim() || null }
          : {}),
      });
      setSubmitting(false);
      onClose();
      onSaved?.();
      emitCasesChanged();
    } catch (err) {
      setSubmitting(false);
      setError(messageUtilisateur(err, "Enregistrement impossible. Réessayez."));
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent className="max-h-[85vh] max-w-[440px] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[14px] font-medium">Modifier l'affaire</DialogTitle>
            <DialogDescription className="text-[12px]">Mettre à jour les informations de l'affaire.</DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-0.5">
                <Label htmlFor="edit-case-reference">Référence</Label>
                <RequiredMark />
              </div>
              <Input
                id="edit-case-reference"
                autoFocus
                value={reference}
                maxLength={64}
                aria-required="true"
                aria-invalid={fieldErrors.reference ? true : undefined}
                aria-describedby={fieldErrors.reference ? "edit-case-reference-error" : undefined}
                onChange={(e) => {
                  setReference(e.target.value);
                  setFieldErrors((f) => ({ ...f, reference: undefined }));
                }}
              />
              {fieldErrors.reference && <FieldError id="edit-case-reference-error">{fieldErrors.reference}</FieldError>}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-0.5">
                <Label htmlFor="edit-case-client">Client</Label>
                <RequiredMark />
              </div>
              <Input
                id="edit-case-client"
                value={clientName}
                maxLength={255}
                aria-required="true"
                aria-invalid={fieldErrors.client ? true : undefined}
                aria-describedby={fieldErrors.client ? "edit-case-client-error" : undefined}
                onChange={(e) => {
                  setClientName(e.target.value);
                  setFieldErrors((f) => ({ ...f, client: undefined }));
                }}
              />
              {fieldErrors.client && <FieldError id="edit-case-client-error">{fieldErrors.client}</FieldError>}
              {initial.client_id && dirty ? (
                <p className="text-xs text-muted-foreground">Enregistrez ou annulez pour ouvrir la fiche du client.</p>
              ) : initial.client_id ? (
                <Link
                  to={`/clients/${encodeURIComponent(initial.client_id)}`}
                  onClick={onClose}
                  className="inline-block text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  Ouvrir la fiche de {initial.client}
                </Link>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-case-matter">Objet de l'affaire</Label>
              <Input
                id="edit-case-matter"
                value={matter}
                maxLength={MATTER_MAX}
                aria-describedby="edit-case-matter-count"
                onChange={(e) => setMatter(e.target.value)}
              />
              <p id="edit-case-matter-count" className="text-right text-[11.5px] tabular-nums text-muted-foreground">
                {matter.length}/{MATTER_MAX}
              </p>
            </div>

            <ClientRoleField idPrefix="edit-case" value={clientRole} onChange={setClientRole} />

            <div className="space-y-1.5">
              <Label htmlFor="edit-case-opposing">Partie adverse</Label>
              <Input
                id="edit-case-opposing"
                value={opposingParty}
                maxLength={255}
                onChange={(e) => setOpposingParty(e.target.value)}
                placeholder="Nom de la personne ou de la société"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-case-counsel">Avocat adverse (optionnel)</Label>
              <Input
                id="edit-case-counsel"
                value={opposingCounsel}
                maxLength={255}
                onChange={(e) => setOpposingCounsel(e.target.value)}
                placeholder="Nom de l’avocat de la partie adverse"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-case-court">Juridiction saisie</Label>
              <Input
                id="edit-case-court"
                list="edit-case-court-list"
                value={court}
                maxLength={255}
                onChange={(e) => setCourt(e.target.value)}
                placeholder="Conseil de prud'hommes de Lyon"
              />
              <datalist id="edit-case-court-list">
                {FRENCH_COURT_PREFIXES.map((prefix) => (
                  <option key={prefix} value={prefix} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-case-jurisdiction">Droit applicable</Label>
              <select
                id="edit-case-jurisdiction"
                value={jurisdiction}
                onChange={(e) => setJurisdiction(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value="">Non défini</option>
                {jurisdictionOptions(initial.jurisdiction ?? "").map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.label}
                  </option>
                ))}
              </select>
            </div>

            {error && (
              <p role="alert" className="text-[12.5px] text-destructive">
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={close} disabled={submitting}>
                Annuler
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Enregistrement…" : "Enregistrer"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      {discardDialog}
    </>
  );
}
