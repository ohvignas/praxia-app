import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createCase, type CaseClientRole } from "@/lib/api/cases";
import { ClientRoleField } from "@/components/cases/ClientRoleField";
import { ConflictCheckPanel, type ConflictCheckResult, type ConflictCheckStatus } from "@/components/cases/ConflictCheckPanel";
import { FRENCH_COURT_PREFIXES } from "@/lib/cases/french-courts";
import { emitCasesChanged } from "@/lib/cases/cases-events";
import { consumeCaseReference, suggestCaseReference } from "@/lib/cases/case-reference";
import { useClients } from "@/hooks/useClients";
import { ClientPicker, type ClientPick } from "@/components/clients/ClientPicker";
import { NewClientDialog } from "@/components/clients/NewClientDialog";
import { FieldError, RequiredMark } from "@/components/ui/field-feedback";
import { messageUtilisateur } from "@/lib/api/user-message";
import { useDiscardGuard } from "@/hooks/useDiscardGuard";

export interface NewCaseDialogProps {
  open: boolean;
  onClose: () => void;
  /** Pre-select an existing client (e.g. from fiche client). */
  defaultClientId?: string;
  defaultClientName?: string;
  /** Called after a case is successfully created (e.g. to refresh a list). */
  onCreated?: () => void;
}

export function NewCaseDialog({
  open,
  onClose,
  defaultClientId,
  defaultClientName,
  onCreated,
}: NewCaseDialogProps) {
  const navigate = useNavigate();
  const clients = useClients(open);
  const [reference, setReference] = useState("");
  const [initialReference, setInitialReference] = useState("");
  const [selected, setSelected] = useState<ClientPick | null>(null);
  const [clientRole, setClientRole] = useState<CaseClientRole | null>(null);
  const [opposingParty, setOpposingParty] = useState("");
  const [opposingCounsel, setOpposingCounsel] = useState("");
  const [conflict, setConflict] = useState<ConflictCheckResult | null>(null);
  // État tenu par le panneau de contrôle seul : le formulaire ne le remet jamais à zéro (sinon une réouverture pendant
  // un contrôle en cours laisserait créer l'affaire sans résultat).
  const [conflictStatus, setConflictStatus] = useState<ConflictCheckStatus>("idle");
  // « Créer l'affaire » cliqué pendant le contrôle : la création part à son issue si aucun conflit n'est trouvé.
  const [createAfterCheck, setCreateAfterCheck] = useState(false);
  // Création demandée puis arrêtée par un conflit trouvé : le conflit est annoncé en alerte.
  const [blockedByConflict, setBlockedByConflict] = useState(false);
  const [court, setCourt] = useState("");
  const [matter, setMatter] = useState("");
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ reference?: string | undefined; client?: string | undefined; role?: string | undefined }>({});

  useEffect(() => {
    if (!open) return;
    const suggested = suggestCaseReference();
    setReference(suggested);
    setInitialReference(suggested);
    setCreateAfterCheck(false);
    setBlockedByConflict(false);
    setError(null);
    setFieldErrors({});
    setSubmitting(false);
    setNewClientOpen(false);
    setClientRole(null);
    setOpposingParty("");
    setCourt("");
    setOpposingCounsel("");
    setMatter("");
    setSelected(
      defaultClientId && defaultClientName
        ? { id: defaultClientId, name: defaultClientName }
        : null,
    );
  }, [open, defaultClientId, defaultClientName]);

  // Saisie commencée : Échap, clic à côté ou « Annuler » demandent confirmation.
  const dirty =
    reference !== initialReference ||
    (selected?.id ?? null) !== (defaultClientId && defaultClientName ? defaultClientId : null) ||
    clientRole !== null ||
    opposingParty !== "" ||
    opposingCounsel !== "" ||
    court !== "" ||
    matter !== "";
  const { requestClose, discardDialog } = useDiscardGuard(dirty, onClose);

  function close() {
    if (submitting) return;
    // Fermer pendant l'attente du contrôle annule la création demandée, même si l'avocat choisit ensuite de continuer.
    setCreateAfterCheck(false);
    requestClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || createAfterCheck) return;
    const ref = reference.trim();
    const errors: { reference?: string; client?: string; role?: string } = {};
    if (!ref) errors.reference = "La référence est obligatoire.";
    if (!selected) errors.client = "Choisissez un client.";
    if (!clientRole) errors.role = "Indiquez la partie que vous représentez.";
    setFieldErrors(errors);
    if (!selected || !clientRole || errors.reference) return;
    if (conflictStatus === "checking") {
      setCreateAfterCheck(true);
      return;
    }
    await create(ref, selected, clientRole);
  }

  async function create(ref: string, client: ClientPick, role: CaseClientRole) {
    setSubmitting(true);
    setError(null);
    try {
      const created = await createCase({
        reference: ref,
        client_name: client.name,
        client_id: client.id,
        client_role: role,
        ...(opposingParty.trim() ? { opposing_party: opposingParty.trim() } : {}),
        ...(opposingCounsel.trim() ? { opposing_counsel: opposingCounsel.trim() } : {}),
        ...(court.trim() ? { court: court.trim() } : {}),
        ...(conflict ? { conflict_checked_at: conflict.checkedAt, conflict_hits: conflict.hits } : {}),
        ...(matter.trim() ? { matter: matter.trim() } : {}),
      });
      consumeCaseReference(ref);
      onClose();
      onCreated?.();
      emitCasesChanged();
      navigate(`/cases/${created.id}`);
    } catch (err) {
      setSubmitting(false);
      setError(`Création impossible. ${messageUtilisateur(err)}`);
    }
  }

  // À l'issue du contrôle : création si rien n'est trouvé. Conflit trouvé ou contrôle en échec : la création demandée
  // est annulée, le panneau reste affiché et le bouton demande un second clic explicite.
  const createRef = useRef(create);
  createRef.current = create;
  const resume = useCallback(() => {
    setCreateAfterCheck(false);
    if (conflictStatus === "conflict") setBlockedByConflict(true);
    if (conflictStatus === "conflict" || conflictStatus === "error") return;
    const ref = reference.trim();
    if (ref && selected && clientRole) void createRef.current(ref, selected, clientRole);
  }, [conflictStatus, reference, selected, clientRole]);
  useEffect(() => {
    if (createAfterCheck && conflictStatus !== "checking") resume();
  }, [createAfterCheck, conflictStatus, resume]);
  // Nouveau contrôle (saisie modifiée) : l'alerte ne vaut que pour le conflit qui a arrêté la création.
  useEffect(() => {
    if (conflictStatus === "checking") setBlockedByConflict(false);
  }, [conflictStatus]);

  const submitLabel = createAfterCheck
    ? "Contrôle des conflits…"
    : submitting
      ? "Création…"
      : conflictStatus === "conflict"
        ? "Créer malgré le conflit signalé"
        : conflictStatus === "error"
          ? "Créer sans contrôle des conflits"
          : "Créer l'affaire";

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && close()}>
        <DialogContent className="max-h-[85vh] max-w-[440px] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[14px] font-medium">Nouvelle affaire</DialogTitle>
            <DialogDescription className="text-[12px]">Démarrer une nouvelle affaire client.</DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-0.5">
              <Label htmlFor="new-case-reference">Référence</Label>
              <RequiredMark />
            </div>
            <Input
              id="new-case-reference"
              autoFocus
              value={reference}
              maxLength={64}
              aria-required="true"
              aria-invalid={fieldErrors.reference ? true : undefined}
              aria-describedby={fieldErrors.reference ? "new-case-reference-error" : undefined}
              onChange={(e) => {
                setReference(e.target.value);
                setFieldErrors((f) => ({ ...f, reference: undefined }));
              }}
              placeholder="AFF-2026-0001"
            />
            {fieldErrors.reference && <FieldError id="new-case-reference-error">{fieldErrors.reference}</FieldError>}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-0.5">
              <Label htmlFor="new-case-client">Client</Label>
              <RequiredMark />
            </div>
            <ClientPicker
              clients={clients.data}
              loading={clients.loading}
              value={selected}
              onChange={(c) => {
                setSelected(c);
                setFieldErrors((f) => ({ ...f, client: undefined }));
              }}
              onCreateNew={() => setNewClientOpen(true)}
              required
              {...(fieldErrors.client ? { errorId: "new-case-client-error" } : {})}
            />
            {fieldErrors.client && <FieldError id="new-case-client-error">{fieldErrors.client}</FieldError>}
          </div>

          <ClientRoleField
            idPrefix="new-case"
            value={clientRole}
            onChange={(r) => {
              setClientRole(r);
              setFieldErrors((f) => ({ ...f, role: undefined }));
            }}
            required
            error={fieldErrors.role ?? null}
          />

          <div className="space-y-1.5">
            <Label htmlFor="new-case-opposing">Partie adverse</Label>
            <Input
              id="new-case-opposing"
              value={opposingParty}
              maxLength={255}
              onChange={(e) => setOpposingParty(e.target.value)}
              placeholder="Nom de la personne ou de la société"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="new-case-counsel">Avocat adverse (optionnel)</Label>
            <Input
              id="new-case-counsel"
              value={opposingCounsel}
              maxLength={255}
              onChange={(e) => setOpposingCounsel(e.target.value)}
              placeholder="Nom de l’avocat de la partie adverse"
            />
          </div>

          <ConflictCheckPanel clientName={selected?.name ?? null} clientId={selected?.id ?? null} opposingParty={opposingParty} opposingCounsel={opposingCounsel} onResult={setConflict} onStatusChange={setConflictStatus} assertive={createAfterCheck || blockedByConflict} />

          <div className="space-y-1.5">
            <Label htmlFor="new-case-court">Juridiction saisie</Label>
            <Input
              id="new-case-court"
              list="new-case-court-list"
              value={court}
              maxLength={255}
              onChange={(e) => setCourt(e.target.value)}
              placeholder="Conseil de prud'hommes de Lyon"
            />
            <datalist id="new-case-court-list">
              {FRENCH_COURT_PREFIXES.map((prefix) => (
                <option key={prefix} value={prefix} />
              ))}
            </datalist>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="new-case-matter">Objet de l'affaire</Label>
            <Input
              id="new-case-matter"
              value={matter}
              maxLength={255}
              onChange={(e) => setMatter(e.target.value)}
              placeholder="Licenciement pour faute grave"
            />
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
            {/* Pendant l'attente du contrôle : `aria-disabled` plutôt que `disabled`, le bouton garde le focus clavier.
                `handleSubmit` ignore les clics tant que la création attend. */}
            <Button
              type="submit"
              disabled={submitting}
              aria-disabled={createAfterCheck ? true : undefined}
              className={createAfterCheck ? "cursor-wait opacity-60" : undefined}
            >
              {submitLabel}
            </Button>
          </div>
        </form>
        </DialogContent>
      </Dialog>

      {discardDialog}

      <NewClientDialog
        open={newClientOpen}
        onClose={() => setNewClientOpen(false)}
        onCreated={(client) => {
          setSelected({ id: client.id, name: client.name });
          setNewClientOpen(false);
        }}
      />
    </>
  );
}
