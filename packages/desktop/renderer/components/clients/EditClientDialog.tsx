import { useEffect, useState } from "react";
import { Building2, User, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/cn";
import { updateClient, type ClientDto, type ClientKind } from "@/lib/api/clients";
import { emitClientsChanged } from "@/lib/clients/clients-events";

export interface EditClientDialogProps {
  open: boolean;
  client: ClientDto;
  onClose: () => void;
  onSaved?: () => void;
}

export function EditClientDialog({ open, client, onClose, onSaved }: EditClientDialogProps) {
  const [kind, setKind] = useState<ClientKind>(client.kind);
  const [name, setName] = useState(client.name);
  const [contact, setContact] = useState(client.contact ?? "");
  const [phone, setPhone] = useState(client.phone ?? "");
  const [emailsDraft, setEmailsDraft] = useState(client.emails.join(", "));
  const [addressLine, setAddressLine] = useState(client.address_line ?? "");
  const [postalCode, setPostalCode] = useState(client.postal_code ?? "");
  const [city, setCity] = useState(client.city ?? "");
  const [siret, setSiret] = useState(client.siret ?? "");
  const [notes, setNotes] = useState(client.notes ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setKind(client.kind);
    setName(client.name);
    setContact(client.contact ?? "");
    setPhone(client.phone ?? "");
    setEmailsDraft(client.emails.join(", "));
    setAddressLine(client.address_line ?? "");
    setPostalCode(client.postal_code ?? "");
    setCity(client.city ?? "");
    setSiret(client.siret ?? "");
    setNotes(client.notes ?? "");
    setError(null);
    setSubmitting(false);
  }, [client]);

  if (!open) return null;
  const isCompany = kind === "company";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Le nom est obligatoire.");
      return;
    }
    setSubmitting(true);
    setError(null);
    const emails = emailsDraft.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    try {
      await updateClient(client.id, {
        name: name.trim(),
        kind,
        contact: contact.trim() || null,
        phone: phone.trim() || null,
        emails,
        address_line: addressLine.trim() || null,
        postal_code: postalCode.trim() || null,
        city: city.trim() || null,
        siret: isCompany ? siret.trim() || null : null,
        notes: notes.trim() || null,
      });
      emitClientsChanged();
      onSaved?.();
      onClose();
    } catch {
      setError("Impossible d'enregistrer. Vérifiez les champs et réessayez.");
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="edit-client-title" className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-lg border border-border bg-card shadow-lg">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
          <h2 id="edit-client-title" className="text-[15px] font-medium text-foreground">Modifier le client</h2>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Fermer">
            <X size={16} strokeWidth={1.5} />
          </Button>
        </div>
        <form onSubmit={(e) => void submit(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setKind("person")} className={cn("flex items-center gap-2 rounded-md border px-3 py-2.5 text-left text-[13px]", !isCompany ? "border-primary bg-primary/5" : "border-border text-muted-foreground")}>
                <User size={15} strokeWidth={1.5} /> Personne physique
              </button>
              <button type="button" onClick={() => setKind("company")} className={cn("flex items-center gap-2 rounded-md border px-3 py-2.5 text-left text-[13px]", isCompany ? "border-primary bg-primary/5" : "border-border text-muted-foreground")}>
                <Building2 size={15} strokeWidth={1.5} /> Personne morale
              </button>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-client-name">{isCompany ? "Raison sociale" : "Nom et prénom"}</Label>
              <Input id="edit-client-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="edit-client-contact">{isCompany ? "Personne de contact" : "Représentant (optionnel)"}</Label>
                <Input id="edit-client-contact" value={contact} onChange={(e) => setContact(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-client-phone">Téléphone</Label>
                <Input id="edit-client-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-client-emails">Adresses email (séparées par des virgules)</Label>
              <Input id="edit-client-emails" value={emailsDraft} onChange={(e) => setEmailsDraft(e.target.value)} />
            </div>
            {isCompany ? (
              <div className="space-y-2">
                <Label htmlFor="edit-client-siret">SIRET / SIREN (optionnel)</Label>
                <Input id="edit-client-siret" value={siret} onChange={(e) => setSiret(e.target.value)} />
              </div>
            ) : null}
            <div className="space-y-2">
              <Label>Adresse postale</Label>
              <Input value={addressLine} onChange={(e) => setAddressLine(e.target.value)} placeholder="12 rue de la Paix" />
              <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                <Input value={postalCode} onChange={(e) => setPostalCode(e.target.value)} placeholder="75002" />
                <Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Paris" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-client-notes">Notes internes (optionnel)</Label>
              <textarea id="edit-client-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Conflit, honoraire, partie adverse…" className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-[13px] shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
            </div>
            {error ? <p className="text-[12.5px] text-destructive">{error}</p> : null}
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-border px-5 py-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Annuler</Button>
            <Button type="submit" disabled={submitting}>{submitting ? "Enregistrement…" : "Enregistrer"}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
