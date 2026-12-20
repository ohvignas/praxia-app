# Page `/onboarding` — design override

## Vision

L'onboarding est l'**impression critique** après le signup. Il doit être :
- **Inline** (pas de redirection vers /settings/* puis retour) — wizard qui contient les forms
- **Skippable** (l'utilisateur peut passer à plus tard sans bloquer)
- **Progressif** (1 thème par étape, pas de surcharge cognitive)
- **Visuel** (sidebar de progression toujours visible)
- **Sortant du dashboard layout** (pas de sidebar de navigation, pas de header, focus total sur l'onboarding)

Référence : Linear, Vercel, Stripe Dashboard onboarding, Notion onboarding.

## Architecture

**Route** : `/onboarding` — déplacée HORS du group `(dashboard)` pour avoir son propre layout sans sidebar.

```
app/onboarding/
  layout.tsx       (auth guard, layout plein écran)
  page.tsx         (server, charge data + délègue au wizard)
  components/
    onboarding-wizard.tsx        (client, state machine)
    step-welcome.tsx
    step-company.tsx
    step-email-prefecture.tsx
    step-drone.tsx
    step-complete.tsx
```

## Layout

```
┌────────────────────────────────────────────────────────────────┐
│  [Logo center top, mt-12]                                       │
│                                                                  │
│        ┌──────────────────────────────────────────────┐         │
│        │  Sidebar steps   │   Step content             │         │
│        │  (left, sticky)  │   (right, max-w-md)        │         │
│        │                  │                             │         │
│        │  ● 1. Bienvenue │   ┌─ Step header ────────┐ │         │
│        │  ○ 2. Société   │   │  H1 + sous-titre      │ │         │
│        │  ○ 3. Email     │   ├──────────────────────┤ │         │
│        │  ○ 4. Drone     │   │  Form / contenu       │ │         │
│        │  ○ 5. Prêt      │   │                       │ │         │
│        │                  │   ├──────────────────────┤ │         │
│        │                  │   │  [Skip] [Suivant →]   │ │         │
│        │                  │   └──────────────────────┘ │         │
│        └──────────────────────────────────────────────┘         │
│                                                                  │
│  Bouton "Quitter l'onboarding" en haut à droite (discret)        │
└────────────────────────────────────────────────────────────────┘
```

Mobile : sidebar disparaît, juste un compteur "2 / 5" en haut.

## Composant `OnboardingWizard`

State machine côté client :
```ts
type StepId = "welcome" | "company" | "email" | "drone" | "complete"
const [currentStep, setCurrentStep] = useState<StepId>(...)
```

Au mount, démarrer sur le **premier step incomplet** (basé sur les données serveur initiales).

## Steps

### 1. Bienvenue

Pas de form. Juste un message d'accueil :

```tsx
<div className="space-y-6 text-center">
  <Plane className="size-14 text-primary mx-auto" />
  <div className="space-y-3">
    <h1 className="text-3xl font-semibold tracking-tight">Bienvenue à bord, {firstName}.</h1>
    <p className="text-muted-foreground max-w-md mx-auto">
      Configurons ton espace en quelques minutes : ta société, ton email préfecture, ton premier drone. Tu pourras tout modifier plus tard.
    </p>
  </div>
  <div className="flex flex-col gap-3 max-w-xs mx-auto">
    <Button size="lg" onClick={() => goToStep("company")}>C'est parti</Button>
    <Button variant="ghost" onClick={() => exitToDashboard()}>
      Plus tard, accède au dashboard
    </Button>
  </div>
</div>
```

### 2. Société exploitant

Form avec :
- companyName (required)
- siret (optionnel)
- operatorReference (optionnel, FR+13)
- address, postalCode, city
- insuranceReference (optionnel)

POST `/api/account/company` (existant probablement) ou PUT.

Boutons bas : `[Plus tard]` (skip vers email) + `[Continuer]` (POST puis next).

### 3. Email de réponse préfecture

```tsx
<p className="text-muted-foreground">
  Quand tu enverras une demande, c'est à cette adresse que la préfecture répondra. C'est l'email que tu utilises au quotidien.
</p>
```

Form :
- platformSender (= From visible, défaut = email de l'user)
- replyToEmail (= Reply-To, important pour capter les réponses)
- senderName (nom affiché)
- internalCopyEmail (optionnel, copie BCC)

POST `/api/account/email-settings` (à vérifier).

### 4. Premier drone

Form :
- uasIdentifier (UAS-FR-XXXXXX, normalisation auto)
- brand
- model
- weightGrams (number)

POST `/api/library/drones` (existant).

Bouton skip explicite : `[Je n'ai pas encore de drone]` + `[Ajouter le drone]`.

### 5. C'est parti !

Récap avec checklist :
```tsx
<div className="space-y-6 text-center">
  <CheckCircle2 className="size-14 text-emerald-500 mx-auto" />
  <div>
    <h1 className="text-3xl font-semibold tracking-tight">Tout est prêt</h1>
    <p className="text-muted-foreground">Tu peux maintenant créer ton premier projet.</p>
  </div>
  <Card className="text-left">
    <CardContent className="p-4 space-y-2">
      <ChecklistItem done label="Profil personnel" />
      <ChecklistItem done={hasCompany} label="Société exploitant" />
      <ChecklistItem done={hasEmail} label="Email préfecture" />
      <ChecklistItem done={hasDrone} label="Premier drone" />
    </CardContent>
  </Card>
  <Button size="lg" asChild>
    <Link href="/projects/new">Créer mon premier projet</Link>
  </Button>
  <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
    Aller au dashboard
  </Link>
</div>
```

## Sidebar steps

```tsx
<nav className="space-y-1">
  {steps.map((step, idx) => {
    const isDone = isStepDone(step.id)
    const isActive = step.id === currentStep
    return (
      <button
        key={step.id}
        onClick={() => setCurrentStep(step.id)}
        className={cn(
          "flex items-center gap-3 w-full rounded-lg px-3 py-2 text-sm transition-colors",
          isActive ? "bg-muted text-foreground font-medium" : "text-muted-foreground hover:bg-muted/50"
        )}
      >
        <div className={cn(
          "size-6 rounded-full border flex items-center justify-center text-xs font-medium",
          isDone ? "bg-emerald-500 border-emerald-500 text-white" : isActive ? "border-foreground" : "border-muted-foreground/30"
        )}>
          {isDone ? <Check className="size-3.5" /> : idx + 1}
        </div>
        <span>{step.label}</span>
      </button>
    )
  })}
</nav>
```

## Animations

- Transitions entre steps : fade + translate-y subtil (300ms ease-out)
- Sidebar : check vert qui s'anime au passage à done

## Persistance / state

- À l'open de la page : query serveur des données existantes (companyProfile, emailSettings, drones)
- Si l'user a déjà certaines données, marquer ces steps comme "done" et démarrer au premier non-done
- Pas de state local persistant — au refresh on relit la BDD

## Quitter

Bouton discret top-right (icon `X` + `Quitter`) qui redirige vers `/dashboard`. Confirmation modale si formulaire en cours d'édition.

## Anti-patterns à éviter

- ❌ Page-checklist statique avec liens "Ouvrir" qui sortent du flux (l'actuel)
- ❌ Onboarding obligatoire qui bloque l'accès au dashboard
- ❌ Demander 10 champs par step
- ❌ Animations lourdes
- ❌ Couleurs flashy
- ❌ Emoji ou illustration cartoon
- ❌ Form long sur 1 page (préférer 1 thème = 1 step)
