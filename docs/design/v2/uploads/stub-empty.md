# Pages Stub (sections à venir)

S'applique à : `/library/telepilots`, `/library/administrative`, `/inbound`, `/calendar`, `/settings/notifications`.

Ces pages doivent être **fonctionnelles** (pas 404) mais informer clairement que la fonctionnalité arrive plus tard.

## Pattern uniforme

```tsx
import { Bell } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { requireUser } from "@/lib/auth/guards"
import Link from "next/link"

export default async function NotificationsPage() {
  await requireUser()
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <p className="text-sm text-muted-foreground">
          Préférences d'alertes par email pour les événements importants de tes demandes.
        </p>
      </div>
      <Card className="border-dashed">
        <CardContent className="flex flex-col items-center justify-center gap-4 py-20 text-center">
          <div className="rounded-full bg-primary/10 p-4">
            <Bell className="size-10 text-primary" />
          </div>
          <div className="space-y-1.5 max-w-md">
            <h3 className="text-lg font-semibold">Bientôt disponible</h3>
            <p className="text-sm text-muted-foreground">
              {phaseSpecificMessage}
            </p>
          </div>
          {ctaSecondaire ? (
            <Button asChild variant="outline">
              <Link href="/dashboard">Retour au dashboard</Link>
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
```

## Customisation par stub

| Page | Icône | Titre | Description |
|---|---|---|---|
| `/library/telepilots` | `Users` | Télépilotes | Cette section permettra de gérer plusieurs télépilotes et leurs documents (pièce d'identité, certificat CATS, attestations). Disponible en Phase 7. |
| `/library/administrative` | `Files` | Documents administratifs | Cette section centralisera les documents exploitant requis (récépissé enregistrement UAS, MANEX, déclaration d'activité, attestation d'assurance). Disponible en Phase 7. |
| `/inbound` | `Inbox` | Inbound | Suivi des réponses préfecture par email. Tu pourras voir si une demande est acceptée, refusée ou si des pièces sont manquantes. Disponible en Phase 8. |
| `/calendar` | `Calendar` | Calendrier | Vue planning de tes missions, demandes en attente et échéances réglementaires. Disponible en Phase suivante. |
| `/settings/notifications` | `Bell` | Notifications | Préférences d'alertes par email pour les événements importants de tes demandes. |

## Variantes

- Le bouton retour est optionnel (mais recommandé sur les pages settings).
- L'icône doit correspondre à celle du sidebar (cohérence visuelle).
- L'accent par défaut est `bg-primary/10 text-primary` ; on peut utiliser un autre accent sémantique si pertinent (ex `info` pour Calendrier).

## Anti-patterns à éviter

- ❌ "Bientôt" en gros sans contexte
- ❌ Page entièrement vide (juste 2 lignes)
- ❌ Lorem Ipsum
- ❌ Faux contenu / faux boutons
- ❌ Mock data visible (fais croire que ça marche alors que non)
