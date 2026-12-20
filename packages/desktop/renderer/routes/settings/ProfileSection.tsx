import { useEffect, useState } from "react";
import { UserRound } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { Section2 } from "@/components/settings/Section2";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useProfile } from "@/hooks/useProfile";
import { useAccountIdentity } from "@/hooks/useAccountIdentity";
import { updateProfile } from "@/lib/api/profile";
import { messageUtilisateur } from "@/lib/api/user-message";

export function ProfileSection() {
  const profile = useProfile();
  const account = useAccountIdentity();

  const [displayName, setDisplayName] = useState("");
  const [barreau, setBarreau] = useState("");
  const [toque, setToque] = useState("");
  const [specialties, setSpecialties] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Seed once the stored profile loads.
  useEffect(() => {
    if (profile.data) {
      setDisplayName(profile.data.display_name);
      setBarreau(profile.data.barreau);
      setToque(profile.data.toque);
      setSpecialties(profile.data.specialties.join(", "));
      setPhone(profile.data.phone);
    }
  }, [profile.data]);

  // The account email is the identity anchor: from the portal account (via the
  // license key) when available, else whatever was previously stored.
  const email = account.identity?.email ?? profile.data?.email ?? "";

  if (profile.loading) {
    return <p className="text-sm text-muted-foreground">Chargement…</p>;
  }

  if (profile.error) {
    return (
      <EmptyState
        icon={UserRound}
        title="Profil indisponible"
        description={`Votre profil n'a pas pu être chargé. ${messageUtilisateur(profile.error)}`}
        action={
          <Button type="button" size="sm" onClick={profile.reload}>
            Réessayer
          </Button>
        }
      />
    );
  }

  const canSave = displayName.trim().length > 0 && !saving;
  const dirty = () => setSaved(false);

  const onSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await updateProfile({
        display_name: displayName.trim(),
        barreau: barreau.trim(),
        toque: toque.trim(),
        specialties: specialties
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length > 0),
        phone: phone.trim(),
        email,
      });
      profile.reload();
      setSaved(true);
    } catch (err) {
      setError(`Enregistrement impossible. ${messageUtilisateur(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section2
      title="Identité d'avocat"
      description="Visible sur les conclusions, mémoires et signatures de courriers. Stockée localement, chiffrée sur ce Mac."
    >
      <div className="rounded-lg border border-border bg-card p-4 space-y-3 max-w-[560px]">
        <div className="space-y-1.5">
          <Label htmlFor="profile-name">Nom affiché</Label>
          <Input
            id="profile-name"
            value={displayName}
            onChange={(e) => {
              setDisplayName(e.target.value);
              dirty();
            }}
            placeholder="Maître Jean Dupont"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="profile-barreau">Barreau</Label>
            <Input
              id="profile-barreau"
              value={barreau}
              onChange={(e) => {
                setBarreau(e.target.value);
                dirty();
              }}
              placeholder="Paris"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profile-toque">Toque</Label>
            <Input
              id="profile-toque"
              value={toque}
              onChange={(e) => {
                setToque(e.target.value);
                dirty();
              }}
              placeholder="C1234"
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="profile-specialties">Spécialisations</Label>
          <Input
            id="profile-specialties"
            value={specialties}
            onChange={(e) => {
              setSpecialties(e.target.value);
              dirty();
            }}
            placeholder="Droit pénal, Droit de la famille"
          />
          <p className="text-[11.5px] text-muted-foreground">Séparez les spécialisations par une virgule.</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="profile-phone">Téléphone professionnel</Label>
            <Input
              id="profile-phone"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                dirty();
              }}
              placeholder="+33 1 23 45 67 89"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profile-email">E-mail du compte</Label>
            <Input id="profile-email" value={email} readOnly disabled placeholder="" />
            <p className="text-[11.5px] text-muted-foreground">
              Rattaché à votre compte praxia.illith.com (modifiable sur le portail).
            </p>
          </div>
        </div>
        {error && <p className="text-[12.5px] text-destructive">{error}</p>}
        <div className="flex items-center justify-end gap-3">
          {saved && <span className="text-[12.5px] text-muted-foreground">Enregistré.</span>}
          <Button type="button" size="sm" onClick={onSave} disabled={!canSave}>
            {saving ? "Enregistrement…" : "Enregistrer"}
          </Button>
        </div>
      </div>
    </Section2>
  );
}
