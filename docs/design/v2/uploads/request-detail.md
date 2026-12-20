# Page `/projects/[projectId]/requests/[requestId]` — design override

Suit Pattern B (Detail) du MASTER.md. Calque sur `project-detail.md`.

## Vision

La page détail demande de vol est le **hub administratif d'une mission**. L'utilisateur :
- Identifie rapidement la demande (titre, projet, statut, dates)
- Voit l'état du dossier (CERFA prêt, pièces, préavis)
- Télécharge le dossier (CERFA, ZIP)
- Modifie ou supprime au besoin

## Anatomie

```
┌──────────────────────────────────────────────────────────────┐
│  Breadcrumb : Projets / {project.name} / {request.title}      │
├──────────────────────────────────────────────────────────────┤
│  Header                                                       │
│  ┌──────────────────────────────────────────────────────┐    │
│  │ H1 titre demande         [Modifier] [Plus ⋯]         │    │
│  │ StatusBadge {status} · Date opération · Régime       │    │
│  └──────────────────────────────────────────────────────┘    │
├──────────────────────────────────────────────────────────────┤
│  Stats grid 4 KPIs                                            │
│  Régime · Date opé · Drones · Pièces fournies                 │
├──────────────────────────────────────────────────────────────┤
│  RequestDossierCard (existant) — CERFA + ZIP                  │
├──────────────────────────────────────────────────────────────┤
│  Layout 2 colonnes (xl:grid-cols-[1fr_320px])                 │
│  ┌────────────────────────────┬────────────────────┐         │
│  │ Description opération       │  Mini-map (zone)    │         │
│  │ Drones sélectionnés (cards) │  Préfecture cible   │         │
│  │ Pièces variables (table)    │  Préavis CERFA      │         │
│  │ Notes / contexte            │                     │         │
│  └────────────────────────────┴────────────────────┘         │
└──────────────────────────────────────────────────────────────┘
```

## Header

```tsx
<nav className="flex items-center gap-1 text-sm text-muted-foreground">
  <Link href="/projects" className="hover:text-foreground">Projets</Link>
  <ChevronRight className="size-3.5" />
  <Link href={`/projects/${project.id}`} className="hover:text-foreground truncate max-w-[200px]">
    {project.name}
  </Link>
  <ChevronRight className="size-3.5" />
  <span className="text-foreground truncate">{request.title}</span>
</nav>

<div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
  <div className="space-y-2 min-w-0">
    <h1 className="text-2xl font-semibold tracking-tight truncate">{request.title}</h1>
    <div className="flex flex-wrap items-center gap-2">
      <RequestStatusBadge status={request.status} />
      {request.operationDate ? (
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Calendar className="size-3.5" />
          {formatDate(request.operationDate)}
        </span>
      ) : null}
      <span className="text-sm text-muted-foreground">·</span>
      <span className="text-sm text-muted-foreground">{flightRegimeLabel}</span>
    </div>
  </div>
  <div className="flex items-center gap-2 shrink-0">
    <Button variant="outline" disabled>
      <Pencil className="size-4" /> Modifier
    </Button>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon"><MoreHorizontal className="size-4" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={duplicate}>
          <Copy className="size-4" /> Dupliquer
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <RequestDeleteButton requestId={request.id} projectId={project.id} title={request.title} />
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
</div>
```

Note : le bouton "Modifier" est `disabled` en V1 (pas de form d'édition, l'utilisateur recrée la demande). L'option "Dupliquer" est aussi V2.

## Stats grid (4 KPIs)

1. **Régime** — icône `ShieldCheck`, value = label régime court (ex "STS-01"), accent default
2. **Date opération** — icône `Calendar`, value = date courte, accent default
3. **Drones** — icône `Plane`, value = count drones, accent default
4. **Pièces fournies** — icône `FileCheck`, value = "{provided}/{total}", accent `success` si tout fourni, sinon `warning`

## RequestDossierCard

Le composant existant `<RequestDossierCard>` reste tel quel — il gère déjà CERFA + ZIP.

À placer en pleine largeur sous le header, avant le layout 2 colonnes.

## Body 2 colonnes

### Colonne gauche

#### Description de l'opération
```tsx
{request.operationDescription ? (
  <Card>
    <CardHeader><CardTitle className="text-base">Description de l'opération</CardTitle></CardHeader>
    <CardContent>
      <p className="text-sm leading-relaxed whitespace-pre-wrap">{request.operationDescription}</p>
    </CardContent>
  </Card>
) : null}
```

#### Drones sélectionnés
```tsx
<Card>
  <CardHeader>
    <CardTitle className="text-base">Drones sélectionnés ({drones.length})</CardTitle>
    <CardDescription>Drones rattachés à cette demande de vol.</CardDescription>
  </CardHeader>
  <CardContent className="space-y-2">
    {drones.length === 0 ? (
      <p className="text-sm text-muted-foreground italic">Aucun drone sélectionné.</p>
    ) : (
      drones.map((d) => (
        <div key={d.id} className="flex items-center gap-3 rounded-lg border p-3">
          <Avatar className="size-9">
            <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
              {initials(d.brand)}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="font-medium leading-tight">{d.brand} {d.model}</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {d.uasIdentifier} · {d.weightGrams} g
            </p>
          </div>
        </div>
      ))
    )}
  </CardContent>
</Card>
```

#### Pièces variables
```tsx
<Card>
  <CardHeader className="flex flex-row items-start justify-between gap-3">
    <div>
      <CardTitle className="text-base">Pièces variables</CardTitle>
      <CardDescription>{provided}/{total} pièces fournies pour ce dossier.</CardDescription>
    </div>
  </CardHeader>
  <CardContent className="p-0">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Pièce</TableHead>
          <TableHead className="w-[120px]">Statut</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {variableDocuments.map((d) => (
          <TableRow key={d.id}>
            <TableCell>
              <div className="flex flex-col gap-0.5">
                <span className="font-medium text-sm">{d.label}</span>
                {isAutogeneratedVariableDocument(d.label) ? (
                  <span className="text-xs text-muted-foreground">Auto-générée</span>
                ) : null}
              </div>
            </TableCell>
            <TableCell>
              {d.status === "PROVIDED" ? (
                <Badge variant="outline" className="gap-1.5 border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-400">
                  <Check className="size-3" /> Fournie
                </Badge>
              ) : (
                <Badge variant="outline" className="gap-1.5 text-muted-foreground">
                  <Circle className="size-3" /> Manquante
                </Badge>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </CardContent>
</Card>
```

#### Notes & contexte
Card avec textareas si présentes (`missionContext`, `professionalProof`, `notes`). Si tout vide, ne pas afficher la card.

### Colonne droite

#### Mini-map zone
Réutilise `<ProjectMiniMap>` créé pour `/projects/[id]`. Mêmes props (latitude, longitude, radiusMeters, mapboxToken).

```tsx
<Card className="overflow-hidden">
  <CardHeader>
    <CardTitle className="text-base">Zone d'opération</CardTitle>
  </CardHeader>
  {hasCoords && mapboxToken ? (
    <ProjectMiniMap latitude={request.latitude!} longitude={request.longitude!} radiusMeters={request.interventionRadiusMeters} mapboxToken={mapboxToken} />
  ) : null}
  <CardContent className="space-y-2">
    {request.address ? <p className="text-sm font-medium">{request.address}</p> : <p className="text-sm text-muted-foreground italic">Pas d'adresse.</p>}
    {(request.postalCode || request.city) ? (
      <p className="text-sm text-muted-foreground">
        {[request.postalCode, request.city].filter(Boolean).join(" ")}
      </p>
    ) : null}
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Compass className="size-3" />
      Rayon {request.interventionRadiusMeters} m
    </div>
  </CardContent>
</Card>
```

#### Préfecture cible
```tsx
<Card>
  <CardHeader>
    <CardTitle className="text-base">Préfecture cible</CardTitle>
  </CardHeader>
  <CardContent>
    <p className="text-sm font-medium">{request.prefectureName || <span className="text-muted-foreground italic">Non renseignée</span>}</p>
  </CardContent>
</Card>
```

#### Préavis CERFA
Réutilise `<PreNoticeWarning>` (factorisé du wizard requests).

```tsx
<Card>
  <CardHeader>
    <CardTitle className="text-base">Préavis CERFA</CardTitle>
  </CardHeader>
  <CardContent className="space-y-3">
    <PreNoticeWarning ... />
    {request.preNoticeWaiver && request.preNoticeWaiverReason ? (
      <div className="rounded-lg bg-muted/40 p-3 space-y-1">
        <p className="text-xs font-medium uppercase text-muted-foreground tracking-wider">Motif</p>
        <p className="text-sm">{request.preNoticeWaiverReason}</p>
      </div>
    ) : null}
  </CardContent>
</Card>
```

## Suppression

`<RequestDeleteButton>` (à créer) :
- DropdownMenuItem destructive
- `confirm()` natif
- DELETE `/api/projects/[id]/requests/[id]` (à vérifier existe — sinon créer)
- Redirige vers `/projects/[id]` au succès

## Anti-patterns à éviter

- ❌ Titre `text-3xl font-bold` (l'actuel)
- ❌ "Demande" en surtitre (l'actuel) — breadcrumb suffit
- ❌ Bouton "Retour au projet" → breadcrumb cliquable suffit
- ❌ Mini-cards "Statut/Régime/Préfecture" qui répètent l'info du header → préférer stats sémantiques
- ❌ Layout 3 colonnes (l'actuel) — 2 colonnes plus claires

## Architecture fichiers

```
apps/web/src/components/projects/request-detail/
  request-detail-view.tsx          (server component)
  request-delete-button.tsx        (client, dropdown destructive)
  request-pieces-table.tsx         (client/server, table pièces)
```

Réutilisation :
- `<ProjectMiniMap>` (déjà créé)
- `<RequestStatusBadge>` (déjà créé)
- `<RequestDossierCard>` (déjà existant)
- `<PreNoticeWarning>` (déjà créé)
