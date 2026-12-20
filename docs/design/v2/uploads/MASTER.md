# Drone EASY — Design System (MASTER)

> Source unique de vérité pour le design de l'app. Toute nouvelle page DOIT lire ce fichier en premier. Si une page nécessite une déviation, créer un override dans `design-system/pages/<page-name>.md`.

---

## 1. Identité de marque

**Drone EASY** — cockpit administratif des télépilotes professionnels.

**Tonalité** : pro, technique, rigoureux. Pas marketing-bling, pas startup-fun. Plus proche de Linear / Vercel / Stripe Dashboard que de Notion / Slack.

**Mots-clés design** : précision, données, sérénité, opérationnel, confiance.

**Anti-patterns à éviter** :
- Couleurs néon, gradients flashy
- Illustrations 3D décoratives
- Typo manuscrite ou "fun"
- Emojis comme icônes
- Copy marketeux excessif (« Boostez vos vols ! »)

---

## 2. Tokens de couleur

Le projet utilise **OKLCH** via shadcn/ui + Tailwind v4. Les vars sont dans `apps/web/src/app/globals.css`.

### Palette neutre actuelle (à conserver)
- Light : blanc → gris très clair → noir profond
- Dark : noir profond → gris moyen → blanc

### Couleurs sémantiques (status) — convention obligatoire

| Usage | Light | Dark | Tailwind class |
|---|---|---|---|
| **Success** (validé, accepté, complet) | `oklch(0.65 0.15 155)` | `oklch(0.7 0.15 155)` | `text-emerald-600` / bg variants |
| **Warning** (à traiter, en attente, préavis serré) | `oklch(0.75 0.15 70)` | `oklch(0.78 0.15 70)` | `text-amber-600` |
| **Error** (refusé, expiré, manquant) | `oklch(0.6 0.22 25)` | `oklch(0.65 0.22 25)` | `text-red-600` |
| **Info** (en cours, en revue) | `oklch(0.6 0.13 240)` | `oklch(0.65 0.13 240)` | `text-blue-600` |
| **Muted** (archivé, brouillon) | `oklch(0.556 0 0)` | `oklch(0.65 0 0)` | `text-muted-foreground` |

### Règles
- **Jamais de hex en dur dans un composant** — utiliser les vars CSS ou les classes Tailwind sémantiques.
- Le contraste foreground/background doit être ≥ 4.5:1 (texte courant) et ≥ 3:1 (texte large/UI).
- **Ne pas conveyer une info uniquement par la couleur** — toujours doubler avec icône ou texte.

---

## 3. Typographie

### Familles
- **Sans** : `Inter` (déjà chargée par Next.js, var `--font-inter`)
- **Mono** : `JetBrains Mono` ou `Geist Mono` pour les codes UAS, IDs, données techniques (à ajouter au layout root quand besoin)

### Échelle
| Token | Tailwind | Usage |
|---|---|---|
| `text-xs` | 12px | Métadonnées, dates, captions |
| `text-sm` | 14px | UI courante, labels, body secondaire |
| `text-base` | 16px | Body principal, formulaires (mobile : iOS no-zoom) |
| `text-lg` | 18px | Sous-titres |
| `text-xl` | 20px | Titres de cards |
| `text-2xl` | 24px | H1 de page |
| `text-3xl` | 30px | Headlines marketing (landing only) |

### Poids
- `font-normal` (400) : body
- `font-medium` (500) : labels, boutons
- `font-semibold` (600) : titres, emphases
- `font-bold` (700) : à éviter sauf headlines marketing

### Règles
- **Jamais de `font-bold` dans l'app dashboard** — `font-semibold` suffit.
- **Line-height** : `leading-relaxed` (1.625) pour body long, `leading-tight` (1.25) pour titres, défaut sinon.
- **Tabular numerals** pour toute donnée chiffrée alignée verticalement (`tabular-nums`).

---

## 4. Spacing & Layout

### Système
4pt grid Tailwind (`gap-1` = 4px, `gap-2` = 8px, `gap-4` = 16px, etc.)

### Règles
- **Padding pages** : géré **automatiquement** par `DashboardShell` (`px-4 md:px-6 py-4 md:py-6`). Les pages dashboard NE DOIVENT PAS rajouter de `px-*` sur leur container racine — ça crée du double padding.
- **Vertical rhythm** : `space-y-6` entre sections principales d'une page, `space-y-3` ou `space-y-4` à l'intérieur d'une section.
- **Container max-width** : `max-w-7xl` pour pages dense, `max-w-3xl` pour formulaires/lecture.
- **Breakpoints** : sm 640 / md 768 / lg 1024 / xl 1280 / 2xl 1536. Approche mobile-first.

### Page anatomy (pattern dashboard)

```
┌─────────────────────────────────────┐
│  PageHeader                         │  ← Titre + sous-titre + actions
├─────────────────────────────────────┤
│  Filters / Tabs (optionnel)         │
├─────────────────────────────────────┤
│  Stats grid (optionnel)             │  ← 2-4 KPI cards
├─────────────────────────────────────┤
│  Content principal                  │  ← Table, list, ou grid
├─────────────────────────────────────┤
│  Empty state (si vide)              │
└─────────────────────────────────────┘
```

---

## 5. Composants — règles d'usage

Tous les composants viennent de **shadcn/ui** (déjà installés dans `apps/web/src/components/ui/`). Ne pas réinventer.

### Button
- `variant="default"` : action primaire, **1 par écran maximum**.
- `variant="outline"` : actions secondaires.
- `variant="ghost"` : actions tertiaires (dans une row, dans un menu).
- `variant="destructive"` : suppression / refus uniquement, jamais pour "Annuler".
- `size="sm"` dans les denses listes, `size` par défaut sinon.

### Card
- Toujours utiliser `<Card>` + `<CardHeader>` + `<CardContent>` (jamais `<div>` qui imite).
- `<CardTitle>` est `text-xl font-semibold` par défaut — ne pas surcharger.
- Padding par défaut OK, ne pas le réduire.

### Badge
- `variant="default"` (primary) : statut actif/principal.
- `variant="secondary"` : informatif neutre.
- `variant="outline"` : informatif secondaire.
- `variant="destructive"` : statut négatif.
- Custom : ajouter classes pour les couleurs sémantiques success/warning quand badge informatif.

### Status indicator (convention projet)
Pour un statut, utiliser **Badge avec icône** :
```tsx
<Badge variant="outline" className="gap-1.5 border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-400">
  <CheckCircle2 className="size-3" />
  Validé
</Badge>
```

### Empty state
Toujours fournir :
- Icône en haut (size 12 ou 14, muted)
- Titre `text-lg font-semibold`
- Description `text-sm text-muted-foreground`
- 1 CTA primaire pour débloquer l'utilisateur

```tsx
<Card className="border-dashed">
  <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
    <Building2 className="size-12 text-muted-foreground" />
    <div className="space-y-1">
      <h3 className="text-lg font-semibold">Aucun client</h3>
      <p className="text-sm text-muted-foreground max-w-sm">
        Ajoute tes entreprises clientes pour les rattacher à tes projets.
      </p>
    </div>
    <Button>Nouvelle entreprise</Button>
  </CardContent>
</Card>
```

### Loading
- Toujours `<Skeleton>` (jamais de spinner bloquant).
- Préserver les dimensions pour éviter le CLS.

---

## 6. Iconographie

- **lucide-react** uniquement (déjà installé).
- **Stroke 1.5** par défaut (Tailwind `[&_svg]:stroke-[1.5]` global ou size-spécifique).
- **Tailles** : `size-3` (12) inline, `size-4` (16) UI, `size-5` (20) navigation, `size-12` (48) empty state.
- **Pas d'emoji**.
- **1 famille d'icônes**, **1 style** (outlined Lucide).

---

## 7. Animations & Motion

- **Durée** : 150–300ms pour micro-interactions.
- **Easing** : `ease-out` pour entrées, `ease-in` pour sorties.
- **Animer uniquement** `transform` et `opacity` (perf).
- **Respecter** `prefers-reduced-motion` (Tailwind `motion-safe:` / `motion-reduce:`).
- **Transitions Sheet/Dialog** : déjà gérées par shadcn, ne pas surcharger.

---

## 8. Patterns de page concrets

### Pattern A — Liste/Index (ex : `/projects`, `/clients`, `/library/drones`)

```
┌──────────────────────────────────────────────────┐
│  H1 + sous-titre              [Action primaire]  │
│  Bandeau filtres (Tabs ou Toggle)                │
├──────────────────────────────────────────────────┤
│  Bloc stats (3-4 KPIs)                           │  optionnel
├──────────────────────────────────────────────────┤
│  Table OU grid de cards                          │
│   - row hoverable                                │
│   - cellule status = badge sémantique            │
│   - actions row = dropdown trois points          │
└──────────────────────────────────────────────────┘
```

### Pattern B — Detail/Edit (ex : `/projects/[id]`, `/clients/[id]`)

```
┌──────────────────────────────────────────────────┐
│  Breadcrumb + H1 + actions (Sheet edit, Delete)  │
├──────────────────────────────────────────────────┤
│  Hero compact : nom, badges, dates clés          │
├──────────────────────────────────────────────────┤
│  Tabs (Vue d'ensemble / Sous-section / ...)      │
├──────────────────────────────────────────────────┤
│  Contenu de l'onglet actif                       │
└──────────────────────────────────────────────────┘
```

### Pattern C — Form (ex : `/projects/new`, sheet `Nouvelle entreprise`)

```
┌──────────────────────────────────────────────────┐
│  H1 + sous-titre court                           │
├──────────────────────────────────────────────────┤
│  Form en sections (Card par section)             │
│   - Card 1 : Identité                            │
│   - Card 2 : Localisation                        │
│   - Card 3 : Détails                             │
├──────────────────────────────────────────────────┤
│  Footer fixe : [Annuler] ........ [Valider]      │
└──────────────────────────────────────────────────┘
```

Pour les forms longs, garder une **navigation latérale d'ancres** (`section#identite`, etc.) si > 3 sections.

### Pattern D — Auth (sign-in/sign-up)

```
┌──────────────────────┬───────────────────────────┐
│  Panel gauche brand  │  Panel droit form         │
│  (50% desktop,       │  (50%, max-w-sm centré)   │
│  hidden mobile)      │                           │
│  - Logo + tagline    │  - H1 + sous-titre        │
│  - 3 bullet features │  - Form                   │
│  - Trust strip       │  - Lien alternatif route  │
└──────────────────────┴───────────────────────────┘
```

Détails dans `design-system/pages/auth.md` (à créer lors de la refonte auth).

---

## 9. Densité d'information

**SaaS B2B pro** = densité **moyenne-haute**. Pas minimaliste.

- Préférer **table** (data-rich) aux cards quand les données sont comparables.
- Cards utilisées quand chaque entité a beaucoup de méta différents.
- Toujours afficher : statut, date dernière modif, propriétaire/créateur.

---

## 10. Accessibilité (rappel obligatoire)

- Contraste ≥ 4.5:1 vérifié.
- `aria-label` sur tout bouton-icône.
- `<label htmlFor>` sur tout `<input>`.
- Focus rings visibles (déjà fournis par shadcn — ne pas surcharger).
- Ordre tab logique.
- Tester avec `prefers-reduced-motion`.
- Champ d'erreur identifié par `aria-invalid` + message lu (`aria-describedby`).

---

## 11. Comment utiliser ce fichier

**Avant de créer/modifier une page** :
1. Lire ce fichier MASTER.md.
2. Vérifier si `design-system/pages/<page-slug>.md` existe — si oui, ses règles **prévalent**.
3. Si pas d'override, suivre le pattern le plus proche dans la section 8.
4. En cas de doute, **demander à l'utilisateur** plutôt que d'improviser.

**Pour créer un override de page** :
- Créer `design-system/pages/<page-slug>.md`.
- Lister UNIQUEMENT les déviations par rapport au MASTER.
- Justifier chaque déviation.

---

## 12. Tâches futures

- [ ] Ajouter une font mono (JetBrains Mono ou Geist Mono) pour codes UAS et IDs techniques
- [ ] Définir les **chart colors** sémantiques (les vars `--chart-*` existent mais sans guidelines)
- [x] Documenter le pattern `/inbound` (3-panes inbox) — voir `pages/inbound.md`
- [ ] Documenter le pattern `/calendar` quand implémenté
- [ ] Standardiser un composant `<StatusBadge variant="success|warning|error|info|muted">`
- [ ] Standardiser un composant `<EmptyState icon title description action>`
- [ ] Audit a11y complet quand on aura les composants stables
