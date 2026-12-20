import { Users, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Membres & sièges du cabinet — gérés sur le portail sécurisé praxia.illith.com.
 * L'app de bureau ne crée pas de membre localement : l'invitation (qui consomme
 * un siège payé et envoie la licence par email) se fait sur le portail, seule
 * source de vérité des licences. On y route via `openPortal`.
 */
export function MembersSection() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-5 space-y-3">
        <div className="flex items-start gap-3">
          <div className="rounded-md bg-muted p-2 text-muted-foreground">
            <Users className="size-5" strokeWidth={1.5} />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">
              Membres &amp; sièges gérés sur le portail
            </p>
            <p className="text-[13px] text-muted-foreground">
              Invitez un collaborateur depuis votre espace cabinet sécurisé. Chaque membre invité
              occupe un siège et reçoit sa licence par email pour activer Praxia sur son Mac.
            </p>
          </div>
        </div>
        <Button type="button" size="sm" onClick={() => void bridge?.openPortal?.("/compte")}>
          <UserPlus strokeWidth={1.5} />
          Inviter le membre
        </Button>
      </div>
    </div>
  );
}
