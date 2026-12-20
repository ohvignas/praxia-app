# Page `/projects/[projectId]` — design override

Suit Pattern B (Detail/Edit) du MASTER.md.

## Vision

La page détail projet est le **hub d'une mission**. L'utilisateur arrive ici après avoir créé un projet ou cliqué sur une card du kanban. Il doit pouvoir :
- Identifier rapidement le projet (nom, client, statut, localisation)
- Voir et créer des demandes de vol
- Modifier rapidement les infos (sans quitter la page)
- Supprimer si besoin

Référence : Linear issue, GitHub issue, Notion page.

## Anatomie

```
┌──────────────────────────────────────────────────────────────┐
│  Breadcrumb : Projets / {nom}                                 │
├──────────────────────────────────────────────────────────────┤
│  Header                                                       │
│  ┌──────────────────────────────────────────────────────┐    │
│  │ H1 nom projet                  [Modifier]  [⋯ Plus]  │    │
│  │ Badge {column}  ·  Avatar+nom client                  │    │
│  └──────────────────────────────────────────────────────┘    │
├──────────────────────────────────────────────────────────────┤
│  Stats grid 4 KPIs                                            │
│  Demandes · À traiter · Drones utilisés · Dernière modif     │
├──────────────────────────────────────────────────────────────┤
│  Layout 2 colonnes (xl:grid-cols-[1fr_320px])                 │
│  ┌────────────────────────────┬────────────────────┐         │
│  │ Description (si présente)  │  Carte localisation │         │
│  │ Demandes de vol (table)    │  Adresse + rayon    │         │
│  │                            │  + bouton "Modifier"│         │
│  └────────────────────────────┴────────────────────┘         │
└──────────────────────────────────────────────────────────────┘
```

## Header

```tsx
<div className="space-y-3">
  {/* Breadcrumb */}
  <nav className="flex items-center gap-1 text-sm text-muted-foreground">
    <Link href="/projects" className="hover:text-foreground">Projets</Link>
    <ChevronRight className="size-3.5" />
    <span className="text-foreground truncate">{project.name}</span>
  </nav>

  {/* Title row */}
  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
    <div className="space-y-2 min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight truncate">{project.name}</h1>
      <div className="flex flex-wrap items-center gap-2">
        <Badge className={columnBadgeClass(project.column.color, project.column.isDone)}>
          <span className={cn("size-1.5 rounded-full", colorDot(project.column.color))} />
          {project.column.label}
        </Badge>
        {project.company ? (
          <Link href={`/clients/${project.company.id}`} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <Avatar className="size-4">
              <AvatarFallback className="bg-primary/10 text-primary text-[9px] font-semibold">
                {initials(project.company.name)}
              </AvatarFallback>
            </Avatar>
            {project.company.name}
          </Link>
        ) : null}
      </div>
    </div>

    <div className="flex items-center gap-2 shrink-0">
      <Button variant="outline" onClick={openEditSheet}>
        <Pencil className="size-4" />
        Modifier
      </Button>
      <Button asChild>
        <Link href={`/projects/${project.id}/requests/new`}>
          <Plus className="size-4" />
          Nouvelle demande
        </Link>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon">
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={openMoveColumn}>
            <Folder className="size-4" /> Changer de colonne
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={confirmDelete}>
            <Trash2 className="size-4" /> Supprimer
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </div>
</div>
```

## Stats grid

4 KPIs via `<StatCard>` :
1. **Demandes** (count `flightRequests`) — icône `Send`, accent `default`
2. **À traiter** (count `flightRequests.status === MISSING_DOCUMENTS`) — icône `AlertCircle`, accent `warning`
3. **Drones utilisés** (count distinct drones via `selectedDrones`) — icône `Plane`, accent `default`
4. **Dernière modif** (relative time via `formatRelativeShort`) — icône `Clock`, accent `default`

## Bloc principal — 2 colonnes

### Colonne gauche (1fr)

#### Description (si présente)
```tsx
{project.description ? (
  <Card>
    <CardHeader>
      <CardTitle className="text-base">Description</CardTitle>
    </CardHeader>
    <CardContent>
      <p className="text-sm whitespace-pre-wrap leading-relaxed">{project.description}</p>
    </CardContent>
  </Card>
) : null}
```

#### Demandes de vol (table moderne)
Card avec table, header avec compteur :
```tsx
<Card>
  <CardHeader className="flex flex-row items-center justify-between">
    <div>
      <CardTitle className="text-base">Demandes de vol</CardTitle>
      <CardDescription>{flightRequests.length} demande(s) liée(s) à ce projet.</CardDescription>
    </div>
    <Button asChild size="sm">
      <Link href={`/projects/${project.id}/requests/new`}>
        <Plus className="size-4" />
        Nouvelle demande
      </Link>
    </Button>
  </CardHeader>
  <CardContent className="p-0">
    {flightRequests.length === 0 ? (
      <EmptyStateInline
        icon={Send}
        title="Aucune demande"
        description="Crée ta première demande de vol pour ce projet."
      />
    ) : (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Titre</TableHead>
            <TableHead>Date d&apos;opération</TableHead>
            <TableHead>Drones</TableHead>
            <TableHead>Statut</TableHead>
            <TableHead className="w-[60px]"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {flightRequests.map((request) => (
            <TableRow key={request.id} className="cursor-pointer hover:bg-muted/40">
              <TableCell>
                <div className="flex flex-col gap-0.5">
                  <Link href={`/projects/${project.id}/requests/${request.id}`} className="font-medium hover:text-primary">
                    {request.title}
                  </Link>
                  <span className="text-xs text-muted-foreground">{request.areaLabel ?? "—"}</span>
                </div>
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {formatDate(request.operationDate)}
              </TableCell>
              <TableCell>
                <span className="text-sm tabular-nums">{request.selectedDrones.length}</span>
              </TableCell>
              <TableCell>
                <RequestStatusBadge status={request.status} />
              </TableCell>
              <TableCell>
                <Button variant="ghost" size="icon" asChild>
                  <Link href={`/projects/${project.id}/requests/${request.id}`}>
                    <ArrowRight className="size-4" />
                  </Link>
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )}
  </CardContent>
</Card>
```

### Colonne droite (320px sur xl)

#### Card Localisation
```tsx
<Card className="overflow-hidden">
  <CardHeader>
    <CardTitle className="text-base">Localisation</CardTitle>
  </CardHeader>
  {hasCoordinates ? (
    <div className="aspect-video">
      <MiniMap latitude={project.latitude} longitude={project.longitude} radiusMeters={project.interventionRadiusMeters} />
    </div>
  ) : null}
  <CardContent className="space-y-3">
    {project.address ? (
      <p className="text-sm font-medium">{project.address}</p>
    ) : null}
    {(project.postalCode || project.city) ? (
      <p className="text-sm text-muted-foreground">
        {[project.postalCode, project.city].filter(Boolean).join(" ")}
      </p>
    ) : null}
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <Compass className="size-3" />
      Rayon {project.interventionRadiusMeters} m
    </div>
  </CardContent>
</Card>
```

`<MiniMap>` : version simplifiée de `<ProjectLocationMap>` en read-only, sans clic ni slider. Si pas de coordonnées, afficher un placeholder discret.

## Sheet "Modifier le projet"

Edit Sheet avec 3 champs simples (nom, description, colonne). Pour la zone géographique, l'utilisateur doit recréer un projet ou utiliser un autre flow (V1 : pas dispo dans le sheet, mention discrète).

```tsx
<Sheet open={isEditing} onOpenChange={setIsEditing}>
  <SheetContent>
    <SheetHeader>
      <SheetTitle>Modifier le projet</SheetTitle>
    </SheetHeader>
    {/* Form simple : nom, description, colonne kanban */}
    <SheetFooter>
      <Button variant="ghost" onClick={cancel}>Annuler</Button>
      <Button onClick={save}>Enregistrer</Button>
    </SheetFooter>
  </SheetContent>
</Sheet>
```

PUT `/api/projects/[projectId]` (existe).

## Suppression

`confirm` natif puis DELETE `/api/projects/[projectId]` (à vérifier qu'elle existe — sinon créer). Redirige vers `/projects` au succès.

## Anti-patterns à éviter

- ❌ Titre `text-3xl font-bold` (l'actuel) → utiliser `text-2xl font-semibold`
- ❌ "Configuration du projet" en surtitre (l'actuel) → breadcrumb suffit
- ❌ Reference code en gros sous le titre → si nécessaire, le mettre en small muted dans le header
- ❌ 4 mini-cards "Zone / Fenêtre / Drones / Pièces" qui répètent l'info des stats → supprimer, redondant
- ❌ Card "État de configuration" avec 4 lignes badges → le statut est déjà dans le header
- ❌ Bouton "Retour aux projets" → breadcrumb cliquable suffit
- ❌ Layout 2 colonnes avec ratio bizarre `[1.25fr_0.95fr]` → préférer `[1fr_320px]`

## Détails techniques

- `formatDate(date | null)` existe dans `@/lib/projects/serializers`
- `getFlightRequestStatusLabel` existe dans `@/lib/projects/constants`
- Une route DELETE pour `/api/projects/[projectId]` doit exister — vérifier ; si non, l'ajouter avec `onDelete: Cascade` géré côté Prisma (FlightRequests cascade)
- `<MiniMap>` à créer : composant client simple basé sur `mapbox-gl` (déjà installé), 200px de hauteur, marker + cercle, scroll/zoom désactivés
- Edit Sheet : composant client `<ProjectEditSheet>` — réutilisable
- `RequestStatusBadge` : composant à factoriser avec mapping (DRAFT, MISSING_DOCUMENTS, READY_TO_SEND, SENT) → couleur sémantique
