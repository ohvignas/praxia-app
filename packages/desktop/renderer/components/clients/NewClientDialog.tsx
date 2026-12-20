import { useState } from "react";
import { Building2, ChevronDown, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { FieldError, RequiredMark } from "@/components/ui/field-feedback";
import { cn } from "@/lib/cn";
import { createClient, type ClientKind } from "@/lib/api/clients";
import { emitClientsChanged } from "@/lib/clients/clients-events";
import { useDiscardGuard } from "@/hooks/useDiscardGuard";

export interface NewClientDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (client: { id: string; name: string }) => void;
}

const emptyForm = {
  kind: "person" as ClientKind,
  name: "",
  contact: "",
  phone: "",
  email: "",
  addressLine: "",
  postalCode: "",
  city: "",
  siret: "",
  notes: "",
};

export function NewClientDialog({ open, onClose, onCreated }: NewClientDialogProps) {
  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);

  function reset() {
    setForm(emptyForm);
    setError(null);
    setNameError(null);
    setEmailError(null);
    setShowMore(false);
    setSubmitting(false);
  }

  function close() {
    reset();
    onClose();
  }

  // Échap, clic à côté ou « Annuler » : confirmation si quelque chose a été saisi.
  const dirty = (Object.keys(emptyForm) as Array<keyof typeof emptyForm>).some((k) => form[k] !== emptyForm[k]);
  const { requestClose, discardDialog } = useDiscardGuard(dirty, close);
  function cancel() {
    if (!submitting) requestClose();
  }

  function patch<K extends keyof typeof emptyForm>(key: K, value: (typeof emptyForm)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key === "name") setNameError(null);
    if (key === "email") setEmailError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const missingName = !form.name.trim();
    const badEmail = !!form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
    setNameError(missingName ? "Le nom est obligatoire." : null);
    setEmailError(badEmail ? "L'adresse email n'est pas valide." : null);
    if (missingName || badEmail) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await createClient({
        name: form.name.trim(),
        kind: form.kind,
        contact: form.contact.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        address_line: form.addressLine.trim() || null,
        postal_code: form.postalCode.trim() || null,
        city: form.city.trim() || null,
        siret: form.kind === "company" ? form.siret.trim() || null : null,
        notes: form.notes.trim() || null,
      });
      emitClientsChanged();
      onCreated?.({ id: created.id, name: created.name });
      close();
    } catch {
      setError("Impossible de créer le client. Vérifiez les champs et réessayez.");
      setSubmitting(false);
    }
  }

  const isCompany = form.kind === "company";

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && cancel()}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-[15px] font-medium">Nouveau client</DialogTitle>
            <DialogDescription className="sr-only">Renseignez les coordonnées du nouveau client.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void submit(e)} noValidate>
            <div className="space-y-5">
              <div className="space-y-2">
                <Label>Type de client</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => patch("kind", "person")}
                    className={cn(
                      "flex items-center gap-2 rounded-md border px-3 py-2.5 text-left text-[13px] transition-colors",
                      !isCompany
                        ? "border-primary bg-primary/5 text-foreground"
                        : "border-border text-muted-foreground hover:bg-muted/60",
                    )}
                  >
                    <User size={15} strokeWidth={1.5} />
                    Personne physique
                  </button>
                  <button
                    type="button"
                    onClick={() => patch("kind", "company")}
                    className={cn(
                      "flex items-center gap-2 rounded-md border px-3 py-2.5 text-left text-[13px] transition-colors",
                      isCompany
                        ? "border-primary bg-primary/5 text-foreground"
                        : "border-border text-muted-foreground hover:bg-muted/60",
                    )}
                  >
                    <Building2 size={15} strokeWidth={1.5} />
                    Personne morale
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-0.5">
                  <Label htmlFor="client-name">{isCompany ? "Raison sociale" : "Nom et prénom"}</Label>
                  <RequiredMark />
                </div>
                <Input
                  id="client-name"
                  value={form.name}
                  onChange={(e) => patch("name", e.target.value)}
                  placeholder={isCompany ? "SAS Méridien" : "Dupont, Jean"}
                  autoFocus
                  aria-required="true"
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? "client-name-error" : undefined}
                />
                {nameError && <FieldError id="client-name-error">{nameError}</FieldError>}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="client-contact">
                    {isCompany ? "Personne de contact" : "Représentant (optionnel)"}
                  </Label>
                  <Input
                    id="client-contact"
                    value={form.contact}
                    onChange={(e) => patch("contact", e.target.value)}
                    placeholder={isCompany ? "Me Durand, associé" : "Optionnel"}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="client-phone">Téléphone</Label>
                  <Input
                    id="client-phone"
                    value={form.phone}
                    onChange={(e) => patch("phone", e.target.value)}
                    placeholder="06 00 00 00 00"
                    inputMode="tel"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="client-email">Email principal</Label>
                <Input
                  id="client-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => patch("email", e.target.value)}
                  placeholder="client@example.com"
                  aria-invalid={emailError ? true : undefined}
                  aria-describedby={emailError ? "client-email-error" : "client-email-hint"}
                />
                {emailError && <FieldError id="client-email-error">{emailError}</FieldError>}
                <p id="client-email-hint" className="text-[11.5px] text-muted-foreground">
                  Sert à la liaison automatique avec la messagerie.
                </p>
              </div>

              {isCompany && (
                <div className="space-y-2">
                  <Label htmlFor="client-siret">SIRET / SIREN (optionnel)</Label>
                  <Input
                    id="client-siret"
                    value={form.siret}
                    onChange={(e) => patch("siret", e.target.value)}
                    placeholder="123 456 789 00012"
                  />
                </div>
              )}

              <button
                type="button"
                aria-expanded={showMore}
                aria-controls="client-more-details"
                onClick={() => setShowMore((v) => !v)}
                className="flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <ChevronDown size={14} strokeWidth={1.5} className={cn("transition-transform", showMore && "rotate-180")} />
                Plus de détails
              </button>

              {showMore && (
                <div id="client-more-details" className="space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="client-address">Adresse</Label>
                    <Input
                      id="client-address"
                      value={form.addressLine}
                      onChange={(e) => patch("addressLine", e.target.value)}
                      placeholder="12 rue de la Paix"
                    />
                    <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                      <div className="space-y-2">
                        <Label htmlFor="client-postal">Code postal</Label>
                        <Input
                          id="client-postal"
                          value={form.postalCode}
                          onChange={(e) => patch("postalCode", e.target.value)}
                          placeholder="75002"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="client-city">Ville</Label>
                        <Input
                          id="client-city"
                          value={form.city}
                          onChange={(e) => patch("city", e.target.value)}
                          placeholder="Paris"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="client-notes">Notes internes (optionnel)</Label>
                    <textarea
                      id="client-notes"
                      value={form.notes}
                      onChange={(e) => patch("notes", e.target.value)}
                      rows={3}
                      placeholder="Contexte, interlocuteur habituel, particularités…"
                      className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-[13px] text-foreground shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    />
                  </div>
                </div>
              )}

              {error && (
                <p role="alert" className="text-[12.5px] text-destructive">
                  {error}
                </p>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={cancel} disabled={submitting}>
                Annuler
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Création…" : "Créer le client"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      {discardDialog}
    </>
  );
}
