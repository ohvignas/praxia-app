# Page `/projects/[projectId]/requests/new` — design override

Suit Pattern C (Form) en wizard 4 steps. Calque sur le wizard de création projet (`project-create.md`).

## Vision

Une demande de vol = beaucoup d'infos : mission, localisation, drones, pièces, préavis. 885 lignes en form monolithique = intimidant et erreurs faciles. Wizard 4 steps pour décomposer.

## Anatomie

```
┌──────────────────────────────────────────────────────────────┐
│  Header compact                                               │
│  ←  Nouvelle demande · {projet}              [Annuler]       │
├──────────────────────────────────────────────────────────────┤
│  Stepper horizontal 4 steps                                   │
│  ●━━━━○━━━━○━━━━○                                             │
│  Mission · Zone · Drones · Pièces                             │
├──────────────────────────────────────────────────────────────┤
│  Step content (max-w-2xl mx-auto)                             │
├──────────────────────────────────────────────────────────────┤
│  Footer fixe                                                  │
│  [← Précédent]                          [Suivant →]           │
└──────────────────────────────────────────────────────────────┘
```

## Steps

### Step 1 — Mission
- **Titre de la demande** (required) — placeholder "Ex : Inspection toiture - Eiffage"
- **Régime de vol** (Select) — OPEN_A1_A3, OPEN_A2, STS_01
- **Date d'opération** (required, date input)
- **Date de report** (optionnelle)
- **Horaires** : Heure début + Heure fin (grid 2 cols)
- **Description de l'opération** (textarea, required) — "Décris l'objectif et le déroulé"
- **Client / bénéficiaire** (optionnel)

Validation step : title, flightRegime, operationDate, operationStartTime, operationEndTime, operationDescription tous remplis.

### Step 2 — Zone d'intervention
- **Adresse** (autocomplete Mapbox) — réutilise hook `useMapboxAddress`
- Auto-fill ville/code postal
- **Zone** (locationLabel, optionnel) — "Champ de Mars"
- **Carte interactive** + slider rayon (30-3000m, défaut 150m)
- Pré-rempli depuis le projet (au mount, copier les valeurs du projet)

Validation : latitude && longitude.

### Step 3 — Drones et paramètres de vol
- **Liste des drones** : cards cliquables avec checkbox (multi-sélection, min 1)
  - Chaque card : avatar marque + nom + UAS-FR-XXX + masse en g
- **Vol à vue (VLOS)** : toggle switch
- **Altitude max** (input number, default 120) — limite OPEN
- **Distance max** (input number, default rayon)
- **Préfecture cible** (input optionnel)

Validation : selectedDroneIds.length >= 1.

### Step 4 — Pièces et préavis
- **Pièces variables** (checklist) :
  - Liste des `variableDocumentTemplates`
  - Pour chaque : checkbox + helper text
  - Auto-cochés pour les "auto-générés" (plan vol, carte aéro)
- **Préavis CERFA 10 jours** (callout warning si dates trop proches)
  - Si non respecté : afficher bandeau ambré + textarea "Motif" (required)
  - Sinon : juste rappel discret
- **Contexte mission** (textarea optionnel) — "Justificatif professionnel, contraintes, etc."
- **Notes internes** (textarea optionnel)

Validation : si préavis violé → preNoticeWaiverReason required.

### Final
Submit → POST `/api/projects/[projectId]/requests` → redirect `/projects/[projectId]/requests/[requestId]`.

## Stepper

Identique au pattern `project-create.md` : ronds verts cochés, ring foreground actif, lignes connectées qui se teintent en emerald.

## Header

```tsx
<div className="flex items-center justify-between mb-6">
  <div className="flex items-center gap-2 min-w-0">
    <Button variant="ghost" size="icon" onClick={cancel} aria-label="Retour">
      <ArrowLeft className="size-4" />
    </Button>
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">Nouvelle demande</p>
      <h1 className="text-lg font-semibold truncate">{project.name}</h1>
    </div>
  </div>
  <Button variant="ghost" size="sm" onClick={cancel}>
    Annuler
  </Button>
</div>
```

## Réutilisation

- `useMapboxAddress` (déjà créé) : autocomplete adresse Step 2
- `<ProjectLocationMap>` : carte Step 2
- `<PreNoticeWarning>` : à factoriser depuis le code existant pour Step 4
- `evaluatePreNotice` du module pre-notice

## Cancel handling

`confirm()` natif si form dirty (au moins un champ modifié vs initial), sinon redirect direct vers `/projects/[id]`.

## Anti-patterns à éviter

- ❌ Form 885 lignes monolithique (l'actuel)
- ❌ 2 colonnes desktop avec carte à droite (l'actuel) — préférer step dédié
- ❌ Pièces variables comme checklist mélangée aux infos mission
- ❌ Bandeau préavis caché en bas — doit être visible Step 4
- ❌ Submit massive qui valide tout en bloc → erreurs invisibles

## Architecture fichiers

```
apps/web/src/components/projects/request-create-wizard/
  request-create-wizard.tsx         (composant racine)
  step-mission.tsx
  step-zone.tsx
  step-drones.tsx
  step-pieces.tsx
  pre-notice-warning.tsx            (factorisation du composant existant)
```

L'ancien `new-flight-request-form.tsx` (885 lignes) sera **supprimé** après migration complète.
