# Page `/projects/new` — design override

Suit Pattern C (Form) du MASTER.md adapté en wizard 3 steps.

## Vision

La création de projet est une **étape importante** : un projet est rattaché à un client, contient des demandes de vol, et a une localisation cartographique. Faire ça en 1 form de 500 lignes intimide.

Pattern : **wizard 3 steps**, comme l'onboarding mais à l'intérieur du dashboard layout (avec sidebar standard).

Référence : Linear "New project", Vercel "New deployment".

## Anatomie

```
┌──────────────────────────────────────────────────────────────┐
│  Header (compact)                                             │
│  ←  Nouveau projet                          [Annuler]         │
├──────────────────────────────────────────────────────────────┤
│  Stepper horizontal (3 steps)                                 │
│  ●━━━━━━━━━━━━━━━━━━━━○━━━━━━━━━━━━━━━━━━━━○                  │
│  Client            Détails              Localisation          │
├──────────────────────────────────────────────────────────────┤
│  Step content (max-w-2xl centré)                              │
│  H2 + sous-titre                                              │
│                                                                │
│  Form fields                                                   │
│                                                                │
├──────────────────────────────────────────────────────────────┤
│  Footer fixe                                                  │
│  [← Précédent]                          [Suivant →]           │
└──────────────────────────────────────────────────────────────┘
```

## Steps

### Step 1 — Client
- Question : "À quel client est rattaché ce projet ?"
- Form : sélecteur Company (tous les actifs de l'user)
- Si vide : empty state avec CTA "Créer une entreprise" (ouvre Sheet `<CompanyCreateSheet>`)
- Validation : companyId required

### Step 2 — Détails
- Question : "Décris le projet"
- Form :
  - **Nom** (required) — placeholder "Ex : Tour Eiffel — captation événement"
  - **Description** (optionnelle, textarea) — "Contexte, objectifs, contraintes…"
  - **Colonne kanban initiale** (Select des columns user, défaut = 1ère colonne ordre 0)
- Validation : name required

### Step 3 — Localisation
- Question : "Où se déroulera l'opération ?"
- Form :
  - **Adresse** (autocomplete Mapbox) — geocoding live
  - Auto-fill : ville, code postal
  - **Carte interactive** (clic pour ajuster centre)
  - **Rayon d'intervention** (slider 30-3000m, défaut 150m)
  - Affichage Lat/Lng en mode read-only
- Validation : latitude && longitude required

## Stepper horizontal

```tsx
<div className="flex items-center justify-center gap-2">
  {steps.map((step, idx) => {
    const isDone = idx < currentIdx
    const isActive = idx === currentIdx
    return (
      <Fragment key={step.id}>
        <div className="flex items-center gap-2">
          <div className={cn(
            "size-7 rounded-full border-2 flex items-center justify-center text-xs font-medium transition-colors",
            isDone ? "bg-emerald-500 border-emerald-500 text-white"
            : isActive ? "border-foreground text-foreground"
            : "border-muted-foreground/30 text-muted-foreground"
          )}>
            {isDone ? <Check className="size-3.5" /> : idx + 1}
          </div>
          <span className={cn(
            "text-sm font-medium hidden sm:inline",
            isActive ? "text-foreground" : "text-muted-foreground"
          )}>{step.label}</span>
        </div>
        {idx < steps.length - 1 ? (
          <div className={cn(
            "h-px w-8 sm:w-16 transition-colors",
            isDone ? "bg-emerald-500" : "bg-border"
          )} />
        ) : null}
      </Fragment>
    )
  })}
</div>
```

## Layout du wizard

```tsx
<div className="flex flex-1 flex-col">
  {/* Header */}
  <div className="flex items-center justify-between mb-6">
    <div className="flex items-center gap-2">
      <Button variant="ghost" size="icon" onClick={cancel} aria-label="Retour">
        <ArrowLeft className="size-4" />
      </Button>
      <h1 className="text-xl font-semibold">Nouveau projet</h1>
    </div>
    <Button variant="ghost" size="sm" onClick={cancel}>
      Annuler
    </Button>
  </div>

  {/* Stepper */}
  <div className="mb-8 px-4 py-4 border-b">{/* stepper */}</div>

  {/* Step content */}
  <div className="flex-1 mx-auto w-full max-w-2xl py-2">
    <div className="space-y-2 mb-6">
      <h2 className="text-2xl font-semibold tracking-tight">{currentStep.title}</h2>
      <p className="text-sm text-muted-foreground">{currentStep.description}</p>
    </div>
    {currentStep.content}
  </div>

  {/* Footer */}
  <div className="border-t pt-4 mt-6">
    <div className="mx-auto max-w-2xl flex items-center justify-between">
      {currentIdx > 0 ? (
        <Button variant="ghost" onClick={previous}>
          <ChevronLeft className="size-4" /> Précédent
        </Button>
      ) : <div />}
      {currentIdx < steps.length - 1 ? (
        <Button onClick={next} disabled={!isStepValid}>
          Suivant <ChevronRight className="size-4" />
        </Button>
      ) : (
        <Button onClick={submit} disabled={isSubmitting || !isStepValid}>
          {isSubmitting ? "Création..." : "Créer le projet"}
        </Button>
      )}
    </div>
  </div>
</div>
```

## Validation

Validation **par step** (pas tout d'un coup) :
- Step 1 valide : `companyId` non vide
- Step 2 valide : `name.trim().length >= 1`
- Step 3 valide : `latitude !== null && longitude !== null`

`isStepValid` calculé via Zod sur un sous-schema partiel par step.

## Persistance

- State local pendant le wizard (pas de save partiel en BDD)
- Au final step → POST `/api/projects` avec tout le payload
- Au succès : `router.replace(/projects/${id})` + `router.refresh()`

## Gestion "Annuler"

`confirm()` natif si l'utilisateur a saisi quelque chose, sinon redirige direct vers `/projects`.

## Mapbox

Le composant `<ProjectLocationMap>` existe déjà. Le réutiliser tel quel dans Step 3.

L'autocomplete d'adresse Mapbox (geocoding v6) existe déjà dans le form actuel — extraire et réutiliser.

## Anti-patterns à éviter

- ❌ Tout en 1 form de 500 lignes (l'actuel)
- ❌ Sidebar verticale comme l'onboarding (overkill ici, on est dans le dashboard)
- ❌ Boutons "Annuler" et "Précédent" qui se confondent
- ❌ Pas de validation de step → bouton "Suivant" toujours actif
- ❌ Submit final qui valide tout en bloc → impossible de savoir où est l'erreur
