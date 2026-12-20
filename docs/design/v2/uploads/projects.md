# Page `/projects` — design override

Suit Pattern A (Liste) avec spécificités kanban customisable.

## Anatomie

```
┌────────────────────────────────────────────────────────────────┐
│  PageHeader                                                     │
│  H1 · sous-titre court                       [+ Nouveau projet] │
├────────────────────────────────────────────────────────────────┤
│  Stats grid 4 KPIs                                              │
│  Total · En cours · À faire · Terminés                          │
├────────────────────────────────────────────────────────────────┤
│  Sub-header                                                     │
│  [Toggle icon-only Liste/Kanban]      [+ Colonne] (kanban only) │
├────────────────────────────────────────────────────────────────┤
│  Vue active (kanban full-height OU table dense)                 │
└────────────────────────────────────────────────────────────────┘
```

## PageHeader

Standard via `<PageHeader>`. Description : `"Pilote tes missions par étapes. Glisse les cartes pour les déplacer."`

## Stats grid

4 cards via `<StatCard>` :
1. **Total** projets — icône `Folder`, accent `default`
2. **En cours** (column non `isDone`) — icône `Loader2`, accent `info`
3. **À faire** (`order === 0`) — icône `Inbox`, accent `default`
4. **Terminés** (column `isDone === true`) — icône `CheckCircle2`, accent `success`

## Sub-header

Toggle compact **icon-only** (pas de label inline) — gain d'espace, plus moderne :
```tsx
<div className="inline-flex rounded-md border bg-background p-0.5">
  <button
    aria-label="Vue kanban"
    aria-pressed={view === "kanban"}
    className={cn(
      "flex size-7 items-center justify-center rounded transition-colors",
      view === "kanban" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
    )}
  >
    <KanbanSquare className="size-4" />
  </button>
  <button aria-label="Vue liste" /* idem */>
    <List className="size-4" />
  </button>
</div>
```

À droite : bouton `<Button variant="outline" size="sm">+ Colonne</Button>` (kanban uniquement).

## Kanban — colonnes

Chaque colonne : card large 300px, hauteur 100%.

### Background subtle de couleur
La couleur de la colonne se reflète subtilement en haut (barre 2px) plutôt qu'en gros dot :
```tsx
<div className="flex w-[300px] shrink-0 flex-col rounded-xl border bg-muted/30">
  <div className={cn("h-1 rounded-t-xl", colorBar(column.color))} />
  <div className="flex items-center justify-between gap-2 px-3 py-2.5">
    <div className="flex min-w-0 items-center gap-2">
      <h3 className="truncate text-sm font-semibold">{column.label}</h3>
      <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
    </div>
    <DropdownMenu>...</DropdownMenu>
  </div>
  {/* SortableContext + cards */}
</div>
```

`colorBar` mapping : `"zinc"` → `"bg-zinc-400/60"`, `"blue"` → `"bg-blue-500/60"`, etc.

Le compteur est juste du texte tabular-nums, pas un Badge — moins lourd visuellement.

### Liste cards
Padding `px-2 py-2`, gap `gap-2`. Scroll vertical `overflow-y-auto`. Hauteur héritée du flex.

### Empty column (sans card)
Très subtle, sans border :
```tsx
<div className="flex flex-1 items-center justify-center px-4 py-8 text-center text-xs text-muted-foreground/70">
  Glisse une carte ici
</div>
```

## Cards projet

Layout :
```
┌─────────────────────────────────┐
│ Nom du projet                    │  ← font-medium, line 1
│ Eiffage Construction             │  ← text-xs muted, optional
│                                  │
│ • Paris 75007    📤 3   il y a 2j│  ← meta line, text-xs
└─────────────────────────────────┘
```

Spec :
- `Card` avec `p-3`, `border` standard
- Hover : `hover:border-foreground/20` + `hover:shadow-sm`
- Drag preview : opacity 0.4 + scale légère
- Card cliquable (lien sur le titre uniquement, pas toute la card pour éviter conflit drag)
- DnD activation distance 8px → click = navigation, drag = move

### Détails meta line
- City avant Send count (sépare par `·` : `Paris · 3 demandes · il y a 2j`)
- Date format **compact** : `1j`, `2 sem`, `3 mois` (pas "il y a 2 jours" qui est trop long)
- Si pas de city : afficher juste `Pas de localisation` muted

### Helper `formatRelativeShort`
```ts
function formatRelativeShort(date: Date): string {
  const now = Date.now()
  const diff = now - date.getTime()
  const minutes = Math.floor(diff / 60_000)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  const weeks = Math.floor(days / 7)
  const months = Math.floor(days / 30)
  if (minutes < 1) return "à l'instant"
  if (minutes < 60) return `${minutes}m`
  if (hours < 24) return `${hours}h`
  if (days < 7) return `${days}j`
  if (weeks < 5) return `${weeks} sem`
  if (months < 12) return `${months} mois`
  return `${Math.floor(months / 12)} an${months >= 24 ? "s" : ""}`
}
```

## Drag overlay

Card duplicate avec rotation légère et shadow plus marquée :
```tsx
<DragOverlay>
  {activeProject ? (
    <ProjectCardPreview project={activeProject} className="rotate-2 shadow-xl" />
  ) : null}
</DragOverlay>
```

## Layout / hauteur

Le container kanban DOIT prendre toute la hauteur disponible **sans** dépendre d'un `minHeight: calc(...)` arbitraire. Solution :
- `ProjectsView` racine en `flex flex-col flex-1` (déjà OK via `dashboard-shell` qui a `flex flex-1`)
- Le kanban en dernier : `flex-1` + `overflow-x-auto`
- Pas de `minHeight: calc(100svh - 12rem)` — fragile

```tsx
<div className="flex flex-1 flex-col">
  {/* PageHeader */}
  {/* Stats */}
  {/* Sub-header */}
  <div className="-mx-4 flex flex-1 gap-4 overflow-x-auto px-4 pb-4 md:-mx-6 md:px-6">
    {/* Columns */}
  </div>
</div>
```

## Animations

- Cards : transition `border-color`, `shadow`, `transform` (200ms)
- Drag : la card source a `opacity 0.4`
- Drag overlay : `rotate-2 shadow-xl` (effet flottant subtil)
- Empty column : transition `border-color` quand `isOver`

## Anti-patterns à éviter

- ❌ Badge variant pour le compteur (trop lourd)
- ❌ "Aucun projet" en placeholder dashed dans une colonne vide (trop visuel)
- ❌ Card avec `cursor-grab` sur tout le bloc (conflit avec liens)
- ❌ Format relatif verbeux ("il y a 2 jours")
- ❌ minHeight calc sur SVH (cassant si UI change)
- ❌ Ouvrir Dialog pour renommer/changer couleur — préférer `Popover` pour ces actions courtes
