# Page `/dashboard` — design override

Suit le **Pattern A** du MASTER.md mais adapté à un dashboard d'accueil.

## Vision

Page d'accueil quand l'utilisateur ouvre l'app. Doit donner une vue **synthétique opérationnelle** :
- Que doit-il faire aujourd'hui ?
- Où en est son activité ?
- Quels sont les blocages éventuels ?

Référence : Linear Inbox / Vercel Overview / Stripe Dashboard.

## Anatomie

```
┌──────────────────────────────────────────────────────────────┐
│  Hero (greeting personnalisé)                                 │
│  Bonjour {prénom}                                             │
│  Voici ton activité aujourd'hui.                              │
├──────────────────────────────────────────────────────────────┤
│  Stats grid (4 KPIs)                                          │
│  Projets actifs · Demandes en cours · À traiter · Acceptées   │
├──────────────────────────────────────────────────────────────┤
│  Bento grid 2 colonnes                                        │
│  ┌──────────────────────┬──────────────────────┐             │
│  │ À traiter (3)        │ Activité récente     │             │
│  │ ┌──────────────────┐ │ Timeline             │             │
│  │ │ Demande X        │ │ - Email reçu         │             │
│  │ │ → CERFA manquant │ │ - Demande envoyée    │             │
│  │ └──────────────────┘ │ - Drone ajouté       │             │
│  └──────────────────────┴──────────────────────┘             │
├──────────────────────────────────────────────────────────────┤
│  Quick actions (cards)                                        │
│  [+ Projet] [+ Demande] [Charger CERFA] [Voir templates]      │
└──────────────────────────────────────────────────────────────┘
```

## Hero

```tsx
<div className="space-y-1">
  <h1 className="text-2xl font-semibold tracking-tight">
    Bonjour {firstName}
  </h1>
  <p className="text-sm text-muted-foreground">
    Voici l'état de ton activité.
  </p>
</div>
```

Pas d'illustration, pas d'emoji. Sobre.

## Stats grid

4 KPIs (utilise le composant `<StatCard>` factorisé) :
1. **Projets actifs** (count Projects où `status IN (DRAFT, NOT_STARTED, IN_PROGRESS)`) — icône `Folder`, accent `default`
2. **Demandes en cours** (FlightRequest où `status IN (DRAFT, MISSING_DOCUMENTS, READY_TO_SEND)`) — icône `Send`, accent `info`
3. **À traiter** (FlightRequest `status = MISSING_DOCUMENTS`) — icône `AlertCircle`, accent `warning`
4. **Acceptées** (FlightRequest `status = SENT` — temporaire en V1, sera "ACCEPTED" Phase 8) — icône `CheckCircle2`, accent `success`

## Bento — À traiter (gauche)

Card avec liste des items qui demandent attention immédiate :
- 3 dernières demandes en `MISSING_DOCUMENTS`
- 3 prochaines missions à J-7 sans CERFA généré
- Templates manquants (CERFA non chargé)

Si rien à traiter :
```tsx
<EmptyState
  icon={CheckCircle2}
  title="Tout est à jour"
  description="Aucune action en attente. Bon vol !"
/>
```

## Bento — Activité récente (droite)

Timeline des 7 derniers événements :
- Création/modification de demande
- CERFA téléchargé
- Drone ajouté
- (Phase 8 : email reçu)

Format compact : icône + titre + relative time (`il y a 2h`).

```tsx
<div className="flex items-start gap-3 py-2">
  <div className="size-7 rounded-full bg-muted flex items-center justify-center">
    <Plane className="size-3.5 text-muted-foreground" />
  </div>
  <div className="flex-1 min-w-0">
    <p className="text-sm">Drone <span className="font-medium">DJI Mini 4 Pro</span> ajouté</p>
    <p className="text-xs text-muted-foreground">il y a 2h</p>
  </div>
</div>
```

V1 : prendre les events de `FlightRequest.updatedAt` + `Drone.createdAt` + `Project.createdAt`, mergés et triés desc, limit 7.

## Quick actions

Grid 2x2 ou 4 cards en ligne :

```tsx
<Card className="hover:bg-muted/30 transition-colors cursor-pointer">
  <Link href="/projects/new" className="block p-4">
    <div className="flex items-start gap-3">
      <div className="rounded-lg bg-primary/10 p-2">
        <Plus className="size-4 text-primary" />
      </div>
      <div className="space-y-0.5 min-w-0">
        <p className="font-medium text-sm">Nouveau projet</p>
        <p className="text-xs text-muted-foreground">Crée un projet pour démarrer une nouvelle mission</p>
      </div>
    </div>
  </Link>
</Card>
```

4 actions :
1. Nouveau projet → `/projects/new`
2. Nouvelle demande → `/projects` (l'utilisateur choisit ensuite le projet)
3. Charger un template CERFA → `/settings/templates/new`
4. Ajouter un drone → `/library/drones/new`

## Onboarding incomplet

Si l'utilisateur n'a **pas** encore complété profil + société + email + au moins 1 drone, afficher en haut un banner discret :

```tsx
<Card className="border-amber-200 bg-amber-50/50 dark:border-amber-950 dark:bg-amber-950/20">
  <CardContent className="flex items-center gap-3 p-4">
    <Sparkles className="size-5 text-amber-600 shrink-0" />
    <div className="flex-1 min-w-0">
      <p className="font-medium text-sm">Configuration à compléter</p>
      <p className="text-xs text-muted-foreground">
        Renseigne ton profil, ta société, ton email et au moins un drone pour préparer tes premières demandes.
      </p>
    </div>
    <Button asChild size="sm" variant="outline">
      <Link href="/onboarding">Continuer</Link>
    </Button>
  </CardContent>
</Card>
```

## Anti-patterns à éviter

- ❌ Hero avec gradient ou image décorative → trop marketing
- ❌ Stats avec valeurs décoratives non opérationnelles
- ❌ Illustrations/emojis dans la timeline
- ❌ Trop de chiffres sans hiérarchie (4 KPIs max)
- ❌ Faire un dashboard "bingo" qui ne sert à rien si l'utilisateur n'a pas de données
