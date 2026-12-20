# Pattern générique — Page Liste (Pattern A)

Override pour toutes les pages d'index : `/projects`, `/library/drones`, `/library/documents`, etc.

S'inspire de la refonte `/clients` mais en plus générique.

## Anatomie

```
┌──────────────────────────────────────────────────────────────┐
│  PageHeader                                                   │
│  ┌─────────────────────────────┬────────────────────────────┐│
│  │ H1                          │  [Action primaire]         ││
│  │ Sous-titre muted            │                            ││
│  └─────────────────────────────┴────────────────────────────┘│
├──────────────────────────────────────────────────────────────┤
│  Stats grid (3-4 KPIs)            ← optionnel mais recommandé│
├──────────────────────────────────────────────────────────────┤
│  Tabs ou filtres + Search                                     │
├──────────────────────────────────────────────────────────────┤
│  Table OU Grid de cards (selon densité)                       │
├──────────────────────────────────────────────────────────────┤
│  Empty state OU No-results                                    │
└──────────────────────────────────────────────────────────────┘
```

## PageHeader (composant à standardiser)

```tsx
<div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
  <div className="space-y-1">
    <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
    {description ? (
      <p className="text-sm text-muted-foreground">{description}</p>
    ) : null}
  </div>
  {action ? <div className="shrink-0">{action}</div> : null}
</div>
```

À placer dans `apps/web/src/components/layout/page-header.tsx` pour réutilisation.

## Stats grid

Pattern carte stat (à factoriser en `apps/web/src/components/layout/stat-card.tsx`) :

```tsx
type StatCardProps = {
  icon: LucideIcon
  label: string
  value: string | number
  accent?: "default" | "success" | "warning" | "info" | "destructive"
}

<Card>
  <CardContent className="flex items-center gap-4 p-4">
    <div className={tone}>
      <Icon className="size-5" />
    </div>
    <div className="space-y-0.5 min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums truncate">{value}</p>
    </div>
  </CardContent>
</Card>
```

Tones :
- `default` : `bg-primary/10 text-primary`
- `success` : `bg-emerald-500/10 text-emerald-600`
- `warning` : `bg-amber-500/10 text-amber-600`
- `info` : `bg-blue-500/10 text-blue-600`
- `destructive` : `bg-red-500/10 text-red-600`

Grid : `grid grid-cols-2 lg:grid-cols-4 gap-4` (4 KPIs) ou `lg:grid-cols-3 gap-4` (3 KPIs).

## Filtres + Search

```tsx
<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
  <Tabs value={filter} onValueChange={setFilter}>
    <TabsList>
      <TabsTrigger value="all">Tous ({total})</TabsTrigger>
      <TabsTrigger value="active">Actifs ({actifs})</TabsTrigger>
    </TabsList>
  </Tabs>
  <div className="relative w-full sm:w-72">
    <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input className="pl-8" placeholder={searchPlaceholder} value={query} onChange={...} />
  </div>
</div>
```

## Table

Wrapper `<Card className="p-0 overflow-hidden">` puis `<Table>` shadcn.

Patterns colonne :
- Avatar : `<Avatar className="size-9">` avec `AvatarFallback bg-primary/10 text-primary text-xs font-semibold`
- Titre row : `<span className="font-semibold">{title}</span>` + `<span className="text-xs text-muted-foreground">{subtitle}</span>` empilés
- Métriques : `tabular-nums`
- Statut : `StatusBadge` avec icône
- Actions : `<DropdownMenu>` avec trigger ghost size-icon `<MoreHorizontal />`

## Empty state premium (pattern uniforme)

```tsx
<Card className="border-dashed">
  <CardContent className="flex flex-col items-center justify-center gap-4 py-16 text-center">
    <div className="rounded-full bg-primary/10 p-4">
      <Icon className="size-10 text-primary" />
    </div>
    <div className="space-y-1.5 max-w-md">
      <h3 className="text-lg font-semibold">{emptyTitle}</h3>
      <p className="text-sm text-muted-foreground">{emptyDescription}</p>
    </div>
    {emptyAction}
  </CardContent>
</Card>
```

## No-results (filtres actifs sans résultat)

```tsx
<Card className="border-dashed">
  <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
    <Search className="size-8 text-muted-foreground" />
    <div className="space-y-1">
      <p className="font-medium">Aucun résultat</p>
      <p className="text-sm text-muted-foreground">
        Essaie de changer les filtres ou la recherche.
      </p>
    </div>
    <Button variant="outline" onClick={clearFilters}>Effacer les filtres</Button>
  </CardContent>
</Card>
```

## À factoriser

Créer dans `apps/web/src/components/layout/` :
- `page-header.tsx` — `<PageHeader title description action />`
- `stat-card.tsx` — `<StatCard icon label value accent />`
- `empty-state.tsx` — `<EmptyState icon title description action />`

À utiliser sur **toutes** les pages liste pour cohérence visuelle.
