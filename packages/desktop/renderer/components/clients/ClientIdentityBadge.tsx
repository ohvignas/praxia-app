import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { StatusBadge } from "@/components/common/StatusBadge";
import { getClient } from "@/lib/api/clients";

/** Badge « Identité à vérifier » d'une affaire : rien si le client est vérifié, absent ou illisible. */
export function ClientIdentityBadge({ clientId }: { clientId: string | null | undefined }) {
  const [unverified, setUnverified] = useState(false);

  useEffect(() => {
    setUnverified(false);
    if (!clientId) return;
    let cancelled = false;
    getClient(clientId)
      .then((d) => {
        if (!cancelled) setUnverified(!d.client.kyc_verified_at);
      })
      .catch(() => {
        // Le badge est un rappel : une erreur de lecture ne doit pas gêner la fiche.
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  if (!unverified) return null;
  return (
    <StatusBadge tone="warning" icon={ShieldAlert}>
      Identité à vérifier
    </StatusBadge>
  );
}
