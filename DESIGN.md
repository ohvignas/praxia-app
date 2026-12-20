# Praxia — Design System (v2 · active)

> Refonte UX/UI complète. Inspirée de Linear / Vercel / Stripe Dashboard. 
> Densité B2B pro pour avocats. Aucun ornement, aucune typographie éditoriale 
> superflue, aucune couleur flashy. Le secret professionnel impose la sobriété.


---

## 1. Identité

**Praxia** — cockpit administratif des avocats. Intelligence artificielle 100 % locale, 
gestion de dossiers, génération de pièces, bibliothèque juridique.

**Tonalité** : pro, technique, rigoureux, confidentiel. Plus proche de Linear / Vercel /
Stripe Dashboard que de Notion ou Slack. Le produit est un **instrument** que l'avocat 
utilise des heures par jour — pas une vitrine.

**Mots-clés design** : précision, données, sérénité, opérationnel, confiance, défendable.

**Anti-patterns à éviter** :
- Couleurs néon, gradients, glassmorphism
- Typographie éditoriale serif (cassée — `GT Sectra`, `Newsreader` interdits)
- Illustrations 3D, décor "AI magic"
- Emojis comme icônes
- Copy marketing ("Boostez votre cabinet !")
- Trois panneaux always-on dans un atelier dossier (trop dense, fatigue visuelle)

---

## 2. Tokens de couleur (OKLCH, neutre + sémantique)

Light mode par défaut. Dark mode opt-in (travail tardif).

### Neutres (échelle complète)

| Token              | Light                 | Dark                  |
|--------------------|-----------------------|-----------------------|
| `background`       | `oklch(1 0 0)`        | `oklch(0.145 0 0)`    |
| `foreground`       | `oklch(0.145 0 0)`    | `oklch(0.985 0 0)`    |
| `card`             | `oklch(1 0 0)`        | `oklch(0.205 0 0)`    |
| `popover`          | `oklch(1 0 0)`        | `oklch(0.205 0 0)`    |
| `primary`          | `oklch(0.205 0 0)`    | `oklch(0.985 0 0)`    |
| `primary-fg`       | `oklch(0.985 0 0)`    | `oklch(0.205 0 0)`    |
| `secondary`        | `oklch(0.97 0 0)`     | `oklch(0.269 0 0)`    |
| `muted`            | `oklch(0.97 0 0)`     | `oklch(0.269 0 0)`    |
| `muted-fg`         | `oklch(0.556 0 0)`    | `oklch(0.708 0 0)`    |
| `border`           | `oklch(0.922 0 0)`    | `oklch(1 0 0 / 10%)`  |
| `ring`             | `oklch(0.708 0 0)`    | `oklch(0.556 0 0)`    |

### Sémantique (status badges)

| Usage                                 | Light                  | Tailwind               |
|---------------------------------------|------------------------|------------------------|
| **Success** — local, validé, sécurisé | `oklch(0.65 0.15 155)` | `emerald-600`          |
| **Warning** — à traiter, en attente   | `oklch(0.75 0.15 70)`  | `amber-600`            |
| **Error** — bloqué, refusé            | `oklch(0.6 0.22 25)`   | `red-600`              |
| **Info** — en cours, neutre           | `oklch(0.6 0.13 240)`  | `blue-600`             |

Valeurs **mode sombre** (équivalents Tailwind 400, lisibles sur fond `0.145`) :

| Usage       | Dark                           | Tailwind       |
|-------------|--------------------------------|----------------|
| **Success** | `oklch(0.765 0.177 163.223)`   | `emerald-400`  |
| **Warning** | `oklch(0.828 0.189 84.429)`    | `amber-400`    |
| **Error**   | `oklch(0.704 0.191 22.216)`    | `red-400`      |
| **Info**    | `oklch(0.707 0.165 254.624)`   | `blue-400`     |

Variables CSS `--success|--warning|--error|--info` (triplet OKLCH sans `oklch()`),
classes Tailwind `text-success`, `bg-success/10`, `border-success/40`, etc.
`destructive` (shadcn) reste inchangé pour les composants shadcn.

### Règles

- **Jamais de hex en dur** dans un composant — utiliser les vars CSS / classes Tailwind.
- Contraste fg/bg ≥ 4.5:1 (texte courant) et ≥ 3:1 (texte large).
- **Ne jamais conveyer une info uniquement par la couleur** — toujours doubler avec icône 
  + texte (le statut "local" est une icône `ShieldCheck` + label "Local", pas seulement vert).
- Le **primary est neutre** (presque noir). Pas de couleur de marque dominante. 
  L'identité Praxia se construit sur la **rigueur typographique et la précision des 
  composants**, pas sur un accent chromatique.

---

## 3. Typographie

**Une seule famille** : `Inter` (déjà chargée).
Une famille mono pour les références techniques : `JetBrains Mono`.

**Plus jamais de serif éditorial.** Pas de `GT Sectra`, pas de `Newsreader`, 
pas de `Source Serif Pro`. La gravitas se gagne par la précision, pas par la déco.

### Échelle

| Token        | Taille   | Usage                                             |
|--------------|----------|---------------------------------------------------|
| `text-xs`    | 12px     | Métadonnées, dates, captions, eyebrows            |
| `text-sm`    | 14px     | UI courante, labels, body secondaire              |
| `text-base`  | 16px     | Body principal                                    |
| `text-lg`    | 18px     | Sous-titres                                       |
| `text-xl`    | 20px     | Titres de Card                                    |
| `text-2xl`   | 24px     | H1 de page (`tracking-tight`)                     |

### Poids

- `font-normal` (400) : body
- `font-medium` (500) : labels, boutons, valeurs de table
- `font-semibold` (600) : titres, emphases
- `font-bold` **interdit** dans l'app (réservé landing marketing)

### Numerals

- Toute donnée chiffrée alignée verticalement : `tabular-nums`.
- Références techniques (`DOSS-4521`, hash, articles `art. 1130`) : `font-mono`.

---

## 4. Spacing & Layout

4pt grid Tailwind. `gap-1`=4, `gap-2`=8, `gap-3`=12, `gap-4`=16, `gap-6`=24, `gap-8`=32.

### Page anatomy (Pattern A — Liste)

```
┌─────────────────────────────────────────────────────────────┐
│ PageHeader  (H1 + sous-titre + action primaire)             │
├─────────────────────────────────────────────────────────────┤
│ Stats grid  (3-4 KPIs, optionnel mais recommandé)           │
├─────────────────────────────────────────────────────────────┤
│ Tabs / Filters + Search                                     │
├─────────────────────────────────────────────────────────────┤
│ Table  (densité moyenne-haute — pas de cards)               │
└─────────────────────────────────────────────────────────────┘
```

### Page anatomy (Pattern B — Détail dossier)

```
┌─────────────────────────────────────────────────────────────┐
│ Breadcrumb : Dossiers › Rousseau c. Lefèvre                 │
├─────────────────────────────────────────────────────────────┤
│ Header : H1 + badges + actions ([Modifier] [+ Pièce] [⋯])   │
├─────────────────────────────────────────────────────────────┤
│ Stats grid (4 KPIs : Pièces · À valider · Conclusions · …)  │
├─────────────────────────────────────────────────────────────┤
│ Tabs : [Vue d'ensemble] [Pièces] [Conclusions] [Assistant]  │
├─────────────────────────────────────────────────────────────┤
│ Contenu de l'onglet actif (un seul à la fois)               │
└─────────────────────────────────────────────────────────────┘
```

**Pas de 3-pane always-on.** L'avocat se concentre sur **une chose à la fois**. 
L'assistant Praxia est un onglet de premier rang ; il est aussi accessible via 
`⌘K` (command palette) ou via "Demander à Praxia" sur sélection de texte.

---

## 5. Composants (référence)

Tous viennent de **shadcn/ui**. Ne pas réinventer.

### `<Button>`

| Variant         | Usage                                                |
|-----------------|------------------------------------------------------|
| `default`       | Action primaire — **1 par écran maximum**            |
| `outline`       | Actions secondaires (Modifier, Annuler)              |
| `ghost`         | Actions tertiaires (dans une row, dans un menu)      |
| `destructive`   | Suppression, révocation                              |

Hauteur par défaut 36px. `size="sm"` (32px) dans les listes denses.

### `<StatCard>` (composant projet)

```tsx
<Card>
  <CardContent className="flex items-center gap-4 p-4">
    <div className="rounded-xl bg-primary/10 p-2.5">
      <Icon className="size-5 text-primary" />
    </div>
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  </CardContent>
</Card>
```

Accents : `default` (foreground/6 + foreground), `success` (`bg-success/10 text-success`),
`warning` (`bg-warning/10 text-warning`), `info` (`bg-info/10 text-info`),
`destructive` (`bg-error/10 text-error`). Tokens sémantiques uniquement, jamais de palette Tailwind brute.

### `<StatusBadge>` (composant projet)

Toujours **icône + texte**. Jamais texte seul, jamais icône seule.

```tsx
<StatusBadge tone="success" icon={ShieldCheck}>Local</StatusBadge>
```

Variantes : `success`, `warning`, `error`, `info`, `muted`. Le libellé reste en `text-foreground`
(les tokens clairs `success/warning/error/info` n'atteignent pas 4,5:1 comme texte sur fond clair) ;
la teinte passe par `border-<ton>/40`, `bg-<ton>/10` et l'icône `text-<ton>`.

### `<CitationChip>` (composant projet)

Renvoi vers une pièce citée dans une réponse de l'assistant.

- `Badge variant="outline"`, `font-mono text-xs tabular-nums`, icône `FileText size-3`.
- Infobulle shadcn `Tooltip` : « nom de la pièce · p. X ».
- Toujours un `<button>` avec un nom accessible. Si la pièce est introuvable : 
  non cliquable (`aria-disabled`).

### Champ requis

Un champ obligatoire porte un **astérisque visible** dans son libellé **et** 
`aria-required` sur le contrôle. L'astérisque seul ne suffit pas.

### `<EmptyState>` (composant projet)

```tsx
<Card className="border-dashed">
  <CardContent className="flex flex-col items-center justify-center gap-4 py-16 text-center">
    <div className="rounded-full bg-primary/10 p-4">
      <Icon className="size-10 text-primary" />
    </div>
    <div className="space-y-1.5 max-w-md">
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
    {action}
  </CardContent>
</Card>
```

---

## 6. Iconographie

- **lucide-react** uniquement (stroke 1.5).
- Tailles : `size-3` (inline), `size-4` (UI), `size-5` (navigation), `size-10` (empty state large).
- **Pas d'emoji.** Pas d'icône colorée custom.

---

## 6 bis. Logo  _(à valider par l'utilisateur)_

**Source unique** : logo NOIR de la charte du site (`projet-site/03-charte/logo/logo-noir.svg`, viewBox `0 0 185 64`) —
carré arrondi (rx 7 sur 32) au ¶ évidé, puis le mot « Praxia ». Composant : `renderer/assets/brand/BrandLogo.tsx`.
Il remplace l'ancien bouclier (`ShieldCheck`) et les tuiles « balance / étincelles + Praxia ».

**Variantes**
- `full` : symbole + mot. En-tête de l'app (`TopBar`, `h-6`) et de l'accueil (`h-7`).
- `mark` : symbole seul. En-têtes d'assistant à côté du mot « Praxia » écrit (`size-6`/`size-7`, `decorative`),
  écran verrouillé (`size-14`), activation de licence (`size-12`), titre « Bienvenue » (`size-5`), splash (48 px),
  favicon (`assets/brand/favicon.svg`).

**Couleur** : une seule encre, `currentColor` = `text-foreground` (presque-noir en clair, presque-blanc en sombre).
Le ¶ est un trou (fill-rule evenodd) : il prend la couleur du fond. Jamais de hex dans un composant.
Exceptions hors React, faute de tokens : favicon (#171717 / #fafafa selon `prefers-color-scheme`), splash (couleur
du texte du splash), icône d'app (#171717, ¶ blanc).

**Tailles minimales** : `full` ≥ 20 px de haut (mot lisible) ; `mark` ≥ 16 px (favicon). En dessous : `mark` seul.

**Zone de protection** : vide autour du logo ≥ ¼ de la hauteur du symbole (ex. 6 px pour `h-6`), ni texte ni bord
de carte dans cette zone.

**Interdits**
- Autre couleur que l'encre du texte (pas de `primary` teinté, pas de couleur sémantique, pas de gris `muted`).
- Déformer, pivoter, recadrer, ajouter ombre / contour / dégradé, mettre le symbole dans une autre forme.
- Recomposer le mot « Praxia » avec une police : toujours le tracé de la charte.
- Revenir au bouclier, à la balance ou aux étincelles comme marque.
- Poser le logo sur un fond chargé (image, motif).

---

## 7. Patterns d'écran spécifiques Praxia

### `/dashboard` — accueil

Greeting "Bonjour Hélène" en `text-2xl font-semibold tracking-tight`.
4 KPIs : Dossiers actifs · Pièces à valider · Conclusions du mois · Conformité.
Bento 2 colonnes : "À traiter aujourd'hui" + "Activité récente".
Quick actions : 4 cards (Nouveau dossier · Nouvelle pièce · Génération · Bibliothèque).

### `/cases` — liste des dossiers

Pattern A standard. 4 KPIs en haut. Tabs (Tous / Actifs / Archivés) + Search. 
Table : avatar (initiales du client) · client · matière · réf mono · pièces · statut · 
dernière modif · `⋯`.

### `/cases/[id]` — atelier dossier  **★ refonte clé**

Pattern B. Breadcrumb, H1, header avec actions, stats 4 KPIs, **tabs** 
[Vue d'ensemble] [Pièces] [Conclusions] [Assistant] [Conformité]. 
**Un seul panneau visible à la fois.**

- **Vue d'ensemble** : carte "Synthèse du dossier" (3-4 phrases auto-générées) + 
  liste "Pièces clés" (max 5) + "Dernières actions Praxia" (3 derniers échanges).
- **Pièces** : table dense (nom · type · pages · statut · indexé le · `⋯`).
- **Conclusions** : liste des documents générés (mémoires, NDA, contrats), 
  card par doc avec bouton "Ouvrir" / "Exporter .docx".
- **Assistant** : chat plein écran sur ce dossier — historique à gauche (300px), 
  conversation au centre, input sticky en bas.
- **Conformité** : score + détails de conformité dossier (PII masqué, sources, 
  audit Loi 25 / RGPD).

### `/library` — bibliothèque légale

Pattern A. Liste à gauche (300px) des packs/codes, lecteur d'article à droite. 
Search globale en haut. Jurisprudence rattachée en bas du lecteur.

### `/settings/compliance` — conformité globale du cabinet

Page dédiée (pas un drawer). Pattern A avec score en gros + métriques + export 
registre Loi 25.

---

## 8. Refonte du Workbench (atelier dossier) — détail UX

### Avant (rejeté)

3 colonnes always-on : rail pièces (260px) · lecteur (fluide) · assistant (360px). 
Densité écrasante, l'œil ne sait pas où se poser. Le chat Praxia gagne 30 % de 
l'écran même quand on lit un mémoire.

### Après

**Une chose à la fois.** Header dossier en haut, stats, puis **tabs**. Le 
contenu de l'onglet occupe la pleine largeur du canvas.

L'avocat peut :
1. **Lire un mémoire** — onglet *Pièces* → clic sur la pièce → lecteur plein écran.
2. **Discuter avec Praxia** — onglet *Assistant* → chat plein écran sur ce dossier.
3. **Voir l'ensemble** — onglet *Vue d'ensemble* → dashboard du dossier.

### Accès rapide à Praxia depuis tous les onglets

- `⌘K` ouvre une **command palette** avec champ "Demander à Praxia…" en haut, 
  options en dessous (Aller à un dossier, Créer une pièce, Ouvrir conformité…).
- *(À venir, non implémenté)* Sur sélection de texte dans un document, une **floating action** discrète apparaîtra : 
  `Demander à Praxia sur cette sélection`. Au clic → ouvre l'écran `/assistant` 
  (pleine page) avec la sélection déjà collée dans l'input.

L'assistant n'est plus un panneau latéral : le side-sheet 420px est **abandonné**. 
Praxia a un écran dédié `/assistant` (entrée « Assistant » de la sidebar, bouton 
« Demander à Praxia », `⌘L`), décrit ci-dessous. L'onglet *Assistant* d'un dossier 
reste le chat scopé à ce dossier.

### `/assistant` — Praxia, pleine page (portée cabinet)

Pattern B simplifié, un seul panneau de conversation visible :

- **Entête** (hauteur min. 56px, `min-h-14`) : titre H1 « Assistant Praxia » (`text-2xl tracking-tight`), 
  portée « Tout le cabinet », où tourne l'IA, pastille d'état (`bg-success` 
  seulement si un modèle est réellement disponible), bouton Historique.
- **Colonne historique** à gauche, **300px**, **repliable** (ouverte par défaut), 
  `<nav aria-label="Historique des conversations">`.
- **Conversation** au centre, colonne de lecture **bornée à 860px** et centrée 
  (jamais 100 % de la largeur sur grand écran), composer sticky en bas.
- **Runtime persistant** : monté au 1er passage dans le `Layout`, puis gardé monté 
  (masqué en CSS hors de `/assistant`), comme la surface assistant d'un dossier — 
  une navigation (y compris déclenchée par un outil de l'agent) ne coupe pas une 
  réponse en cours.
- **Pré-remplissage** : « Demander à Praxia : « … » » (`⌘K`) navigue ici et pose le 
  texte dans le champ, une fois le fil ouvert stable.

---

## 9. Empty states & onboarding

Un empty state existe pour CHAQUE page vide :

- **Dashboard sans dossier** : "Créez votre premier dossier client pour commencer."
- **Dossiers liste vide** : idem.
- **Atelier sans pièce** : "Aucune pièce indexée. Glissez vos PDF dans cette fenêtre 
  pour démarrer."
- **Atelier sans conclusion** : "Aucun document généré. Démarrez une conclusion ou 
  un contrat depuis l'assistant."
- **Bibliothèque sans pack installé** : "Téléchargez le pack France pour accéder au 
  Code civil, Cour de cassation, jurisprudence…"

Format uniforme (cf. §5).

---

## 10. Onboarding incomplet (bandeau)

Si l'avocat n'a pas configuré profil + cabinet + 2FA + premier pack légal téléchargé, 
afficher en haut du Dashboard un **bandeau ambre discret** (`bg-amber-50/50`) avec 
CTA "Continuer la configuration".

---

## 11. Accessibilité

- Contraste ≥ 4.5:1.
- `aria-label` sur tout bouton-icône.
- `<label htmlFor>` sur tout input.
- Focus rings shadcn (ne pas surcharger).
- Ordre tab logique.
- Respect `prefers-reduced-motion`.

---

## 12. Comment utiliser ce document

1. Avant de créer/modifier une page : **lire ce fichier**.
2. Si une page nécessite déviation : créer `proposals/pages/<page-slug>.md` avec 
   les déviations + justification.
3. En cas de doute : **demander** plutôt qu'improviser.
