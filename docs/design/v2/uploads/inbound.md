# Override page — `/inbound` (3-panes)

> Déviation par rapport au MASTER.md et au pattern `list-page.md`.
> La boîte mail a une densité et une structure spécifiques.

## Layout

```
┌─────────────────────────────────────────────────────────────────┐
│  Header : H1 + sous-titre · [Sync] [Nouveau]                    │
├──────────┬──────────────────────────┬───────────────────────────┤
│  Sidebar │  Liste threads            │  Conversation            │
│  220px   │  360px                    │  flex-1                  │
└──────────┴──────────────────────────┴───────────────────────────┘
```

- Hauteur globale : `h-[calc(100dvh-7rem)]` (full minus header dashboard).
- Gap entre panes : `gap-4`.
- Chaque pane scrolle indépendamment.

## Mobile (< md)

Drill-down 1-pane :
- Default : liste threads visible plein écran.
- Sidebar : Sheet déclenché par bouton hamburger en haut.
- Conversation : remplace la liste threads quand un thread est sélectionné. Bouton retour (ArrowLeft) affiché uniquement en < md.

## Sidebar (col 1)

- `<nav>` + sections empilées avec `space-y-6`.
- Headers section : `text-xs font-semibold uppercase tracking-wider text-muted-foreground` + `px-3 py-1`.
- Items : `<Link>` styled, `flex items-center gap-2 rounded-md px-3 py-1.5 text-sm`.
- Sélectionné : `bg-muted font-medium border-l-2 border-primary`.
- Hover : `hover:bg-muted/50`.
- Icônes lucide size-4.

## Liste threads (col 2)

- Card avec `rounded-lg border` autour de la liste.
- Row : padding `p-3`, séparateur `border-b`.
- Hauteur ~80px par row.
- Hover `hover:bg-muted/50`, sélectionné `bg-muted`.
- Layout row :
  - Ligne 1 : dot unread (size-2 bg-primary) · sender · date (tabular-nums) · attachment icon
  - Ligne 2 : subject (font-medium si unread)
  - Ligne 3 : preview (`text-xs text-muted-foreground line-clamp-1`)
  - Ligne 4 (optionnelle) : badge "Lié" (text-xs emerald)
- Skeleton 8 rows pendant load.
- Infinite scroll via IntersectionObserver, sentinel en bas.

## Conversation (col 3)

- Card avec `rounded-lg border`, structure header / scroll / footer sticky.
- Header :
  - Subject `text-xl font-semibold`.
  - Sous-titre count messages + participants `text-sm text-muted-foreground truncate`.
  - Popover lien FR/Project (deux boutons size-sm `<Button variant="outline">`).
- Messages : collapsibles, dernier expanded par défaut. Border-b entre.
- Body HTML : `prose prose-sm dark:prose-invert max-w-none` + `dangerouslySetInnerHTML` après `sanitizeIncomingHtml`.
- PJ : link button `border rounded-md px-3 py-1.5 text-sm hover:bg-muted/50`.
- Footer sticky `border-t p-3`, gauche `[Répondre] [Transférer]`, droite `[Archiver]`.

## Compose sheet

- `<Sheet side="right">` `w-full sm:max-w-2xl flex flex-col`.
- Indicateur d'auto-save en bas à gauche : "Enregistrement…" / "Enregistré il y a Xs".
- Bouton "Envoyer" disabled tant que `to` ou `subject` vides.

## Couleurs sémantiques

- Unread dot : `bg-primary` (size-2 rounded-full).
- Lié indicator : `text-emerald-600 dark:text-emerald-400`.
- NEEDS_REAUTH banner : `bg-amber-50/50 border-amber-500/40` + `text-amber-700 dark:text-amber-300`.
- Failed message : `text-destructive` icône AlertTriangle.

## Empty states

- Aucun compte connecté : Card border-dashed, icône `MailPlus` size-10 dans `rounded-full bg-primary/10 p-4`, titre, description, CTA "Connecter Gmail".
- Compte connecté mais sync vide : icône `Inbox` size-10 muted, "Aucun email dans ce dossier".
- Filtre actif sans résultat : pattern no-results de `list-page.md`.

## Justification

- 3-panes au lieu de la liste standard car le contenu (thread + conversation) ne tient pas en table.
- Densité plus haute que les listes Cards habituelles : c'est un client mail, on veut voir 8-12 threads à l'écran.
- Override mobile drill-down : les 3-panes ne tiennent pas en < md, on adopte le pattern Apple Mail / Spark.
