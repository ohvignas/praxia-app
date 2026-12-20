# Pages Auth (`/sign-in`, `/sign-up`, `/forgot-password`) — design override

Suit le **Pattern D (Auth)** du MASTER.md.

## Vision

Les pages auth sont la première impression utilisateur. Doivent transmettre **confiance + précision** (pas marketing-bling). Référence : Linear, Vercel, Stripe Dashboard.

## Routes

| Route | Statut | Rôle |
|---|---|---|
| `/sign-in` | canonique | Connexion |
| `/sign-up` | canonique | Inscription |
| `/forgot-password` | nouveau | Demande reset (V1 = stub "à venir") |
| `/reset-password?token=…` | nouveau | Reset avec token (V1 = stub) |
| `/login` | redirect 308 → `/sign-in` | Compatibilité |
| `/register` | redirect 308 → `/sign-up` | Compatibilité |

## Layout split-screen (desktop)

```
┌────────────────────────┬─────────────────────────────────┐
│  Panel gauche (50%)    │  Panel droit (50%)              │
│  hidden lg:block       │                                 │
│                        │                                 │
│  Logo + nom            │      ┌────────────────────┐    │
│                        │      │  H1 + sous-titre   │    │
│  Tagline H1            │      │                    │    │
│  Bullet 1 ✓ ...        │      │  Form              │    │
│  Bullet 2 ✓ ...        │      │  - Email           │    │
│  Bullet 3 ✓ ...        │      │  - Password 👁     │    │
│                        │      │                    │    │
│  Trust strip           │      │  [Submit]          │    │
│                        │      │                    │    │
│  bg avec pattern       │      │  Lien route alt.   │    │
│  subtil dot/grid       │      └────────────────────┘    │
└────────────────────────┴─────────────────────────────────┘
```

## Mobile (sm)

Le panel gauche disparaît. Form panel prend toute la largeur, avec le logo en haut au-dessus du form (compact).

## Implémentation layout

`apps/web/src/app/(auth)/layout.tsx` doit être refondu pour passer en grid 2 colonnes :

```tsx
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="hidden lg:flex">
        <AuthBrandPanel />
      </div>
      <div className="flex items-center justify-center p-6 md:p-10">
        <div className="w-full max-w-sm">
          {children}
        </div>
      </div>
    </div>
  )
}
```

## Composant `AuthBrandPanel`

Local à `apps/web/src/components/auth/`.

- Background : `bg-zinc-900` (light mode) / `bg-zinc-950` (dark) avec **pattern dot/grid subtil** (Tailwind via `bg-[radial-gradient(...)]` ou un SVG en data-uri)
- Texte : blanc, espacé (max-width content)
- Padding : `p-12`
- Vertical layout :
  - `flex-1 flex flex-col justify-between` (logo top, content middle, trust bottom)
  - **Top** : Logo + "Drone EASY" wordmark
  - **Middle** : tagline en `text-2xl font-semibold leading-tight tracking-tight` + 3 bullets `text-sm` avec icône `<Check className="size-4 text-emerald-400" />`
  - **Bottom** : trust strip discret en `text-xs text-zinc-400`

Bullets pour V1 :
1. ✓ Génération CERFA automatique
2. ✓ Suivi des demandes préfecture
3. ✓ Bibliothèque drones et télépilotes

Trust strip :
- `Conformité RGPD · Données chiffrées · Hébergement européen`

## Composant Form (`/sign-in`)

```tsx
<div className="space-y-6">
  <div className="space-y-2 text-center">
    <Logo size={32} className="mx-auto" />
    <h1 className="text-2xl font-semibold tracking-tight">Bienvenue</h1>
    <p className="text-sm text-muted-foreground">
      Connecte-toi pour retrouver tes projets et tes demandes.
    </p>
  </div>

  <form className="space-y-4">
    <FieldEmail />          // type=email, autoComplete="email", autoFocus
    <FieldPassword          // type=password, autoComplete="current-password"
      showStrengthMeter={false}
      forgotPasswordLink     // affiche "Mot de passe oublié ?" à droite du label
    />
    <Button className="w-full">Connexion</Button>
  </form>

  <p className="text-center text-sm text-muted-foreground">
    Pas encore de compte ?{" "}
    <Link href="/sign-up" className="font-medium text-foreground underline-offset-4 hover:underline">
      Créer un compte
    </Link>
  </p>
</div>
```

## Composant Form (`/sign-up`)

Identique à sign-in mais avec en plus :
- 2 colonnes Prénom + Nom
- Email pro
- Password (avec **strength meter actif**)
- Confirmation password
- Checkbox CGU avec lien

```tsx
<FieldPassword
  showStrengthMeter={true}
  autoComplete="new-password"
  helper="Au moins 12 caractères"
/>
```

## Composants partagés à créer

### `<FieldEmail>` (`apps/web/src/components/auth/field-email.tsx`)
- Wrap `<Label>` + `<Input>` shadcn
- Props : `id`, `error`, `register` (RHF)
- Toujours `type="email" autoComplete="email" inputMode="email" spellCheck={false}`

### `<FieldPassword>` (`apps/web/src/components/auth/field-password.tsx`)
- `type` togglable via state local (input visibility)
- Bouton œil (icon `Eye` / `EyeOff` lucide) à droite **dans** l'input (`relative` + absolute positioning)
- aria-label "Afficher/Masquer le mot de passe"
- Props : `autoComplete`, `showStrengthMeter`, `forgotPasswordLink`, `helper`, `error`, `register`
- Si `showStrengthMeter=true` : afficher `<PasswordStrengthMeter value={field.value} />` sous l'input
- Si `forgotPasswordLink=true` : afficher `<Link href="/forgot-password">Mot de passe oublié ?</Link>` à droite du label

### `<PasswordStrengthMeter>` (`apps/web/src/components/auth/password-strength-meter.tsx`)
- 4 segments horizontaux (`h-1 rounded-full`)
- Score basé sur **règles simples sans bibliothèque externe** (pour V1) :
  - Score 0 : < 8 chars
  - Score 1 : ≥ 8 chars
  - Score 2 : ≥ 12 chars
  - Score 3 : ≥ 12 chars + au moins 1 chiffre + 1 lettre
  - Score 4 : ≥ 12 chars + chiffre + lettre + caractère spécial
- Couleurs : 0=red, 1=red/orange, 2=amber, 3=blue, 4=emerald
- Label dessous : "Trop court" / "Faible" / "Moyen" / "Bon" / "Excellent"
- (Plus tard, en sécurité Phase, on remplace par `zxcvbn-ts`.)

## Schémas Zod

`apps/web/src/lib/auth/schemas.ts` (existant) doit être mis à jour :

```ts
const passwordSchema = z.string()
  .min(12, "Au moins 12 caractères")  // augmenté de 8 → 12 (NIST 2024)

export const signupSchema = z.object({
  firstName: z.string().trim().min(1, "Prénom requis"),
  lastName: z.string().trim().min(1, "Nom requis"),
  email: z.string().trim().email("Email invalide"),
  password: passwordSchema,
  confirmPassword: passwordSchema,
  terms: z.boolean().refine((v) => v === true, "Tu dois accepter les conditions"),
}).refine((d) => d.password === d.confirmPassword, {
  message: "Les mots de passe ne correspondent pas",
  path: ["confirmPassword"],
})

export const loginSchema = z.object({
  email: z.string().trim().email("Email invalide"),
  password: z.string().min(1, "Mot de passe requis"),
})
```

## Anti-patterns à éviter

- ❌ Card centrée seule sur fond muted → générique, déjà fait
- ❌ Texte "Assistance password plus tard" sur le label
- ❌ Boutons `bg-primary` solid black qui ne respectent pas le brand
- ❌ Pas de focus visible
- ❌ Confondre `autoComplete="current-password"` (login) et `"new-password"` (signup)
- ❌ Padding du panel gauche < `p-10` → ne respire pas
- ❌ Mobile : afficher quand même le panel gauche → trop dense
- ❌ Strength meter sur sign-in (login = current-password, on n'évalue pas la force)

## Sécurité minimum V1

(Voir `docs/superpowers/specs/2026-05-05-auth-security-roadmap.md` pour le plan complet à venir.)

V1 :
- ✅ Password min 12 chars
- ✅ Autocomplete attributes corrects
- ✅ httpOnly + sameSite=lax + secure cookie (déjà en place)
- ✅ bcryptjs 12 rounds (déjà en place)
- ✅ Pas d'énumération d'email (déjà en place)
- ⏳ Rate limiting → roadmap sécurité
- ⏳ Account lockout → roadmap sécurité
- ⏳ CSRF Origin check → roadmap sécurité
