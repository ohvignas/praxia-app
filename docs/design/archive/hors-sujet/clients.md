# Page `/clients` — design override

Suit le **Pattern A (Liste/Index)** du MASTER.md, avec spécificités CRM.

## Layout

```
┌─────────────────────────────────────────────────────────────┐
│  PageHeader                                                  │
│  ┌──────────────────────────────┬───────────────────────┐   │
│  │ Clients                      │  [+ Nouvelle ent.]    │   │
│  │ Tes entreprises clientes     │                       │   │
│  └──────────────────────────────┴───────────────────────┘   │
├─────────────────────────────────────────────────────────────┤
│  Stats grid (4 cards)                                        │
│  ┌──────────┬──────────┬──────────┬──────────┐              │
│  │ Total    │ Actifs   │ Projets  │ Sect prin│              │
│  │ 12       │ 9        │ 23       │ BTP      │              │
│  └──────────┴──────────┴──────────┴──────────┘              │
├─────────────────────────────────────────────────────────────┤
│  Filtres (Tabs : Tous / Actifs / Inactifs) + Search          │
├─────────────────────────────────────────────────────────────┤
│  Table (densité moyenne)                                     │
│  ┌────────────────────────────────────────────────────┐     │
│  │ AVATAR  │ Entreprise        │ Secteur │ Ville │... │     │
│  │  EC     │ Eiffage Constr.   │ BTP     │ Paris │... │     │
│  │         │ SIRET 123456...   │         │       │    │     │
│  └────────────────────────────────────────────────────┘     │
├─────────────────────────────────────────────────────────────┤
│  Empty state (si zéro client)                                │
└─────────────────────────────────────────────────────────────┘
```

## PageHeader

```tsx
<div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
  <div className="space-y-1">
    <h1 className="text-2xl font-semibold tracking-tight">Clients</h1>
    <p className="text-sm text-muted-foreground">
      Tes entreprises clientes et les contacts associés.
    </p>
  </div>
  <CompanyCreateSheet>
    <Button size="default">
      <Plus className="size-4" /> Nouvelle entreprise
    </Button>
  </CompanyCreateSheet>
</div>
```

## Stats grid

4 cartes en `grid grid-cols-2 lg:grid-cols-4 gap-4`. Chaque carte :

```tsx
<Card className="p-0">
  <CardContent className="flex items-center gap-4 p-4">
    <div className="rounded-xl bg-primary/10 p-2.5">
      <Building2 className="size-5 text-primary" />
    </div>
    <div className="space-y-0.5">
      <p className="text-xs text-muted-foreground">Total entreprises</p>
      <p className="text-2xl font-semibold tabular-nums">{count}</p>
    </div>
  </CardContent>
</Card>
```

KPIs à afficher :
1. **Total** entreprises (active + inactive)
2. **Actifs** (`isActive=true`)
3. **Projets rattachés** (somme `_count.projects`)
4. **Secteur principal** (industry le plus fréquent ou "—" si vide)

## Filtres + Search

```tsx
<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
  <Tabs defaultValue="all">
    <TabsList>
      <TabsTrigger value="all">Tous</TabsTrigger>
      <TabsTrigger value="active">Actifs</TabsTrigger>
      <TabsTrigger value="inactive">Inactifs</TabsTrigger>
    </TabsList>
  </Tabs>
  <div className="relative w-full sm:w-64">
    <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input className="pl-8" placeholder="Rechercher…" />
  </div>
</div>
```

Filtre + search côté **client** (les listes restent petites, pas besoin de SSR re-fetch).

## Table

Utiliser `<Table>` shadcn. Colonnes :

| Col | Largeur | Contenu |
|---|---|---|
| Avatar | 48px | Initiales (2 lettres) sur fond muted |
| Entreprise | flex | `name` (semibold) + `siret` ou `industry` en muted dessous |
| Secteur | 140px | Badge variant="secondary" si présent, "—" sinon |
| Ville | 160px | text muted |
| Projets | 100px | badge avec count |
| Statut | 100px | StatusBadge (Actif vert / Inactif gris) |
| Actions | 64px | DropdownMenu trois points |

```tsx
<TableRow className="cursor-pointer hover:bg-muted/50">
  <TableCell>
    <Avatar className="size-9">
      <AvatarFallback className="text-xs font-semibold bg-primary/10 text-primary">
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  </TableCell>
  <TableCell>
    <div className="flex flex-col">
      <span className="font-semibold">{name}</span>
      <span className="text-xs text-muted-foreground">{siret ?? industry ?? "—"}</span>
    </div>
  </TableCell>
  ...
</TableRow>
```

Au clic sur la row : `router.push(`/clients/${id}`)` (la page détail viendra Phase 7 — pour V1, dropdown actions seulement).

## Dropdown actions par row

- **Modifier** (Phase 7 — pour V1, toast.info)
- **Désactiver** / **Réactiver** (toggle isActive)
- **Supprimer** (DELETE, gère 409 conflict avec toast)

## Empty state

```tsx
<Card className="border-dashed">
  <CardContent className="flex flex-col items-center justify-center gap-4 py-16 text-center">
    <div className="rounded-full bg-primary/10 p-4">
      <Building2 className="size-10 text-primary" />
    </div>
    <div className="space-y-1.5 max-w-md">
      <h3 className="text-lg font-semibold">Aucun client pour l'instant</h3>
      <p className="text-sm text-muted-foreground">
        Ajoute tes entreprises clientes pour pouvoir y rattacher tes projets et organiser tes contacts.
      </p>
    </div>
    <CompanyCreateSheet>
      <Button>
        <Plus className="size-4" /> Nouvelle entreprise
      </Button>
    </CompanyCreateSheet>
  </CardContent>
</Card>
```

## Sheet de création

Garder le `<CompanyCreateSheet>` actuel mais :
- Le rendre **2 colonnes** sur les blocs adresse (postal/ville) et secteur/SIRET
- Améliorer l'empty placeholder avec exemples concrets
- Ajouter un footer fixe avec [Annuler] [Créer]

## Détails techniques

- **Avatar initials** : helper `initials(name)` qui prend 2 premières lettres significatives ("Eiffage Construction" → "EC", "Vinci" → "VI").
- **Filter + search** : `useState` + `useMemo`, pas de re-fetch.
- **Empty state vs no-results** : si filtre/search retourne 0 mais qu'il y a des données, montrer "Aucun résultat" + bouton "Effacer les filtres".

## Anti-patterns à éviter

- ❌ Cards en grid (j'avais fait ça — pour CRM avec données comparables, table > cards)
- ❌ Boutons "Désactiver" et "Supprimer" inline visibles (encombrement visuel — passer en dropdown)
- ❌ Empty state textuel sans icône (déshumanisé)
- ❌ Stats KPI sans icône colorée (manque de hiérarchie)
- ❌ Search en input nu sans icône loupe
