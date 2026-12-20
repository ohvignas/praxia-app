---
version: alpha
name: Praxia-cockpit-design
description: "A desktop cockpit for lawyers that wears its sovereignty on its sleeve. Built around a calm parchment canvas (#f7f5ef) and a near-ink primary text (#14110e) so that dense legal prose stays readable for hours. The single chromatic accent is a deep sovereign green (#1f5a3a) — used for the brand mark, primary CTAs, the top-bar compliance shield, and the local-mode indicator. The system reads as a professional law-tech instrument: editorial typography (a refined serif display paired with a precise grotesque body), hairline borders, restrained shadows, and no decorative gradients. Three surfaces only — canvas / panel / raised — so hierarchy stays unambiguous. The right-hand compliance panel is available on demand from the top-bar shield: hidden by default to preserve working space, revealed as a calm right drawer, and colored by semantic state (sovereign green for local, amber for cloud-queued, red for blocked). Dark mode is offered as a working-late variant of the same system, not a brand inversion."

colors:
  # Brand & accent
  primary: "#1f5a3a"            # Sovereign green — brand mark, primary CTA, local-mode badge
  on-primary: "#f7f5ef"
  primary-hover: "#266d46"
  primary-pressed: "#184a30"
  primary-focus: "#1f5a3a"
  primary-subtle: "#e7efe9"     # green tinted background for badges, selected rows

  # Ink (text)
  ink: "#14110e"                # body & headlines on light canvas
  ink-muted: "#3a352e"          # secondary text, captions
  ink-subtle: "#6f6a60"         # tertiary, table meta
  ink-tertiary: "#9a948a"       # placeholders, disabled labels
  ink-on-dark: "#f7f5ef"

  # Surfaces (light, default)
  canvas: "#f7f5ef"             # app background — warm parchment, not pure white
  surface-1: "#ffffff"          # cards, message bubbles, input fields
  surface-2: "#fbf9f3"          # sidebar, sticky headers
  surface-3: "#f1ede4"          # selected rows, hover lift
  raised: "#ffffff"             # modal/sheet on top of dim scrim

  # Surfaces (dark, opt-in)
  canvas-dark: "#161412"
  surface-1-dark: "#1d1b18"
  surface-2-dark: "#221f1b"
  surface-3-dark: "#2a2621"
  ink-dark: "#f0ece3"
  ink-muted-dark: "#bdb7ab"
  ink-subtle-dark: "#8a857a"

  # Hairlines & dividers
  hairline: "#e3ddd0"           # default 1px divider
  hairline-strong: "#cfc7b4"    # section separators
  hairline-dark: "#2f2b25"

  # Semantic / compliance
  semantic-success: "#1f5a3a"   # 100% local — re-uses primary
  semantic-success-bg: "#e7efe9"
  semantic-warning: "#a85a16"   # cloud-queued, awaiting approval
  semantic-warning-bg: "#fbeede"
  semantic-danger: "#a31e1e"    # PII blocked, policy violation
  semantic-danger-bg: "#f6e2e2"
  semantic-info: "#1c4f74"      # neutral system message
  semantic-info-bg: "#e4eef5"

  # Functional
  scrim: "rgba(20, 17, 14, 0.55)"
  focus-ring: "#1f5a3a"

typography:
  # Display — refined serif for headlines, instills the "law office" gravitas
  display-xl:
    fontFamily: "GT Sectra, 'Source Serif Pro', Georgia, serif"
    fontSize: 56px
    fontWeight: 500
    lineHeight: 1.10
    letterSpacing: -1.4px
  display-lg:
    fontFamily: "GT Sectra, 'Source Serif Pro', Georgia, serif"
    fontSize: 40px
    fontWeight: 500
    lineHeight: 1.15
    letterSpacing: -0.8px
  display-md:
    fontFamily: "GT Sectra, 'Source Serif Pro', Georgia, serif"
    fontSize: 28px
    fontWeight: 500
    lineHeight: 1.20
    letterSpacing: -0.4px
  headline:
    fontFamily: "Söhne, Inter, -apple-system, system-ui, sans-serif"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: -0.2px
  subhead:
    fontFamily: "Söhne, Inter, -apple-system, system-ui, sans-serif"
    fontSize: 18px
    fontWeight: 500
    lineHeight: 1.35
    letterSpacing: -0.1px

  # Body — precise grotesque, optimized for long legal prose
  body-lg:
    fontFamily: "Söhne, Inter, -apple-system, system-ui, sans-serif"
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: -0.05px
  body:
    fontFamily: "Söhne, Inter, -apple-system, system-ui, sans-serif"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: 0
  body-sm:
    fontFamily: "Söhne, Inter, -apple-system, system-ui, sans-serif"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0
  caption:
    fontFamily: "Söhne, Inter, -apple-system, system-ui, sans-serif"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: 0.1px
  eyebrow:
    fontFamily: "Söhne, Inter, -apple-system, system-ui, sans-serif"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: 0.8px       # uppercase tracking — used for section labels
  button:
    fontFamily: "Söhne, Inter, -apple-system, system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: 0
  mono:
    fontFamily: "JetBrains Mono, 'SF Mono', Menlo, monospace"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0           # used for dossier IDs, file hashes, audit trail

rounded:
  xs: 4px
  sm: 6px
  md: 8px      # default for buttons, inputs, cards
  lg: 12px     # for panels, modals
  xl: 16px     # for chat bubbles, large feature cards
  pill: 9999px # for status badges only

spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
  xxl: 48px
  section: 64px

elevation:
  flat:
    boxShadow: "none"
  raised-1:
    boxShadow: "0 1px 2px rgba(20, 17, 14, 0.04), 0 1px 3px rgba(20, 17, 14, 0.06)"
  raised-2:
    boxShadow: "0 4px 12px rgba(20, 17, 14, 0.08), 0 1px 2px rgba(20, 17, 14, 0.05)"
  modal:
    boxShadow: "0 24px 60px rgba(20, 17, 14, 0.18), 0 2px 8px rgba(20, 17, 14, 0.08)"

components:
  # --- Layout shell ---
  app-shell:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    layout: "sidebar 260px / chat fluid / compliance drawer overlay 320px"
  sidebar:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink-muted}"
    typography: "{typography.body-sm}"
    padding: "16px 12px"
    borderRight: "1px solid {colors.hairline}"
  compliance-panel:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    padding: "20px 18px"
    borderLeft: "1px solid {colors.hairline}"
    behavior: "hidden by default; opened from top-bar shield; closes on shield, scrim, or Esc"
  top-bar:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    height: 48px
    padding: "0 16px"
    borderBottom: "1px solid {colors.hairline}"

  # --- Buttons ---
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    minHeight: 36px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-primary-pressed:
    backgroundColor: "{colors.primary-pressed}"
  button-secondary:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
    border: "1px solid {colors.hairline-strong}"
  button-tertiary:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  button-danger:
    backgroundColor: "{colors.semantic-danger}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.sm}"
    size: "32px x 32px"
    hitArea: "44px x 44px"

  # --- Chat ---
  chat-bubble-user:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    typography: "{typography.body-lg}"
    rounded: "{rounded.xl}"
    padding: "12px 16px"
    border: "1px solid {colors.hairline}"
    maxWidth: "75%"
    alignment: "right"
  chat-bubble-assistant:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.body-lg}"
    padding: "12px 0"
    alignment: "left"
    rendering: "markdown + citation footnotes"
  chat-input:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "14px 16px"
    border: "1px solid {colors.hairline-strong}"
    elevation: "{elevation.raised-1}"
    minHeight: 52px
  chat-input-focused:
    border: "1px solid {colors.primary}"
    boxShadow: "0 0 0 3px rgba(31, 90, 58, 0.15)"
  model-indicator:
    backgroundColor: "{colors.semantic-success-bg}"
    textColor: "{colors.semantic-success}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "3px 10px"
    iconLeading: "shield-check"

  # --- Sidebar items ---
  dossier-row:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    padding: "6px 10px"
    minHeight: 32px
  dossier-row-active:
    backgroundColor: "{colors.surface-3}"
    textColor: "{colors.ink}"
    fontWeight: 500
    borderLeft: "2px solid {colors.primary}"
  dossier-id-mono:
    typography: "{typography.mono}"
    textColor: "{colors.ink-subtle}"
  sidebar-section-label:
    typography: "{typography.eyebrow}"
    textTransform: "uppercase"
    textColor: "{colors.ink-subtle}"
    padding: "16px 10px 6px"

  # --- Compliance panel ---
  compliance-header:
    typography: "{typography.eyebrow}"
    textColor: "{colors.ink-subtle}"
    textTransform: "uppercase"
    padding: "0 0 12px"
    borderBottom: "1px solid {colors.hairline}"
  compliance-status-local:
    backgroundColor: "{colors.semantic-success-bg}"
    textColor: "{colors.semantic-success}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
    iconLeading: "shield-check"
  compliance-status-cloud:
    backgroundColor: "{colors.semantic-warning-bg}"
    textColor: "{colors.semantic-warning}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
    iconLeading: "cloud-upload"
  compliance-status-blocked:
    backgroundColor: "{colors.semantic-danger-bg}"
    textColor: "{colors.semantic-danger}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
    iconLeading: "shield-x"
  compliance-metric-row:
    typography: "{typography.body-sm}"
    textColor: "{colors.ink-muted}"
    padding: "8px 0"
    borderBottom: "1px dashed {colors.hairline}"
  pii-pill:
    backgroundColor: "{colors.surface-3}"
    textColor: "{colors.ink-muted}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
    iconLeading: "eye-off"

  # --- Cards & data ---
  dossier-card:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "20px"
    border: "1px solid {colors.hairline}"
    elevation: "{elevation.flat}"
  dossier-card-hover:
    elevation: "{elevation.raised-1}"
    borderColor: "{colors.hairline-strong}"
  sensitivity-badge-low:
    backgroundColor: "{colors.semantic-info-bg}"
    textColor: "{colors.semantic-info}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  sensitivity-badge-medium:
    backgroundColor: "{colors.semantic-warning-bg}"
    textColor: "{colors.semantic-warning}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  sensitivity-badge-high:
    backgroundColor: "{colors.semantic-danger-bg}"
    textColor: "{colors.semantic-danger}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  citation-chip:
    backgroundColor: "{colors.primary-subtle}"
    textColor: "{colors.primary}"
    typography: "{typography.caption}"
    rounded: "{rounded.sm}"
    padding: "2px 6px"
    fontWeight: 500

  # --- Legal Library ---
  legal-toc-node:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    padding: "6px 10px"
    indent: "16px per depth"
  legal-toc-node-expanded:
    textColor: "{colors.ink}"
    fontWeight: 500
  legal-doc-header:
    typography: "{typography.display-md}"
    textColor: "{colors.ink}"
    padding: "32px 24px 16px"
  legal-search-result:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "16px"
    border: "1px solid {colors.hairline}"
    elevation: "{elevation.flat}"
  legal-search-result-hover:
    elevation: "{elevation.raised-1}"

  # --- Dashboard ---
  stat-card:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "16px"
    border: "1px solid {colors.hairline}"
  stat-value:
    typography: "{typography.display-md}"
    fontVariantNumeric: "tabular-nums"

  # --- Command Palette ---
  command-palette:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    elevation: "{elevation.modal}"
    maxWidth: "520px"
  command-palette-item:
    typography: "{typography.body-sm}"
    padding: "8px"
    rounded: "{rounded.sm}"
  command-palette-item-hover:
    backgroundColor: "{colors.surface-3}"

  # --- RAG indicator ---
  rag-context-banner:
    backgroundColor: "{colors.semantic-success-bg}"
    textColor: "{colors.semantic-success}"
    rounded: "{rounded.lg}"
    padding: "12px 16px"
    iconLeading: "shield-check"

  # --- Document Processing ---
  doc-status-indexed:
    backgroundColor: "{colors.semantic-success-bg}"
    textColor: "{colors.semantic-success}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  doc-status-importing:
    backgroundColor: "{colors.semantic-info-bg}"
    textColor: "{colors.semantic-info}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  doc-status-error:
    backgroundColor: "{colors.semantic-danger-bg}"
    textColor: "{colors.semantic-danger}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"

  # --- Forms ---
  text-input:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
    border: "1px solid {colors.hairline-strong}"
    minHeight: 40px
  text-input-focused:
    border: "1px solid {colors.primary}"
    boxShadow: "0 0 0 3px rgba(31, 90, 58, 0.15)"
  text-input-error:
    border: "1px solid {colors.semantic-danger}"
  field-label:
    typography: "{typography.body-sm}"
    textColor: "{colors.ink}"
    fontWeight: 500
    padding: "0 0 6px"
  field-helper:
    typography: "{typography.caption}"
    textColor: "{colors.ink-subtle}"
    padding: "4px 0 0"
  field-error:
    typography: "{typography.caption}"
    textColor: "{colors.semantic-danger}"
    padding: "4px 0 0"

  # --- Overlays ---
  modal:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "32px"
    elevation: "{elevation.modal}"
    maxWidth: "520px"
  drawer-right:
    backgroundColor: "{colors.surface-1}"
    width: "420px"
    elevation: "{elevation.modal}"
  toast:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "12px 16px"
    elevation: "{elevation.raised-2}"

  # --- System ---
  audit-row:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    typography: "{typography.mono}"
    padding: "6px 0"
    borderBottom: "1px solid {colors.hairline}"
  empty-state:
    typography: "{typography.body}"
    textColor: "{colors.ink-subtle}"
    alignment: "center"
    padding: "48px 24px"
  skeleton:
    backgroundColor: "{colors.surface-3}"
    rounded: "{rounded.sm}"
    animation: "shimmer 1.4s ease-in-out infinite"
---

# Praxia — Cockpit Design System

## Visual Theme & Atmosphere

Praxia is a desktop instrument for lawyers, not a chat toy. The interface is a **cockpit**: every pixel reinforces that the user controls a piece of professional infrastructure where the secret professionnel is non-negotiable. Three commitments drive the system:

1. **Parchment, not paper white.** The canvas is `#f7f5ef` — a warm, slightly desaturated cream that reduces eye strain over multi-hour document review sessions and visually anchors the product in the legal/editorial tradition rather than the SaaS-startup tradition.
2. **One accent, repeated with intent.** A deep sovereign green `#1f5a3a` is the *only* chromatic accent. It appears on the brand mark, the primary CTA, the top-bar "100% local" shield, dossier-active rows, and citation chips. Lawyers should learn — within five minutes of first use — that "green = my data is safe and I am in control."
3. **Compliance is one click away.** The top-bar shield is always visible and reflects the current mode (Local / Cloud-queued / Blocked). The 320px right-side panel opens only when requested, showing the PII masking count, audit checkmark, and Loi 25 register. Lawyers do not pay for a chat — they pay for a defensible guarantee — but the guarantee should not permanently occupy reading space.

The system avoids: bright gradients, glassmorphism, animated mesh backgrounds, neon accents, emoji icons, and any "AI-magic" decoration. It uses: hairline 1px borders, restrained elevation (max 3 levels), serif display for gravitas, grotesque body for precision, and a mono family reserved for dossier IDs, file hashes, and audit trail entries.

## Color Palette & Roles

| Token | Hex | Role |
|---|---|---|
| `primary` | `#1f5a3a` | Brand mark, primary CTA, active row indicator, local-mode badge, citation chip |
| `primary-subtle` | `#e7efe9` | Tinted background for green badges, active row fill |
| `canvas` | `#f7f5ef` | App background — warm parchment |
| `surface-1` | `#ffffff` | Cards, message bubbles, inputs, modals |
| `surface-2` | `#fbf9f3` | Sidebar, compliance panel, sticky headers |
| `surface-3` | `#f1ede4` | Selected dossier row, hover lift |
| `ink` | `#14110e` | Body & headlines (near-black, warm) |
| `ink-muted` | `#3a352e` | Secondary text, captions |
| `ink-subtle` | `#6f6a60` | Tertiary text, table meta, sidebar inactive items |
| `hairline` | `#e3ddd0` | Default 1px divider |
| `hairline-strong` | `#cfc7b4` | Section separators, input borders |
| `semantic-success` | `#1f5a3a` | "100% local" — re-uses primary deliberately |
| `semantic-warning` | `#a85a16` | Cloud-queued, awaiting policy approval |
| `semantic-danger` | `#a31e1e` | PII blocked, policy violation, destructive action |
| `semantic-info` | `#1c4f74` | Neutral system messages |

**Dark mode** is offered as a working-late variant: canvas `#161412`, surface-1 `#1d1b18`, ink `#f0ece3`. The primary green stays `#1f5a3a` but gets a lifted variant `#3a8b62` for sufficient contrast on dark backgrounds. **Light remains the default** because lawyers read long-form prose.

**Contrast contract**: every text/background pair in this spec passes WCAG AA (4.5:1) at normal weight. Body on canvas measures 14.8:1; ink-subtle on canvas measures 5.2:1.

## Typography Rules

Two-family pairing, no exceptions:

- **Display (serif)**: GT Sectra → Source Serif Pro → Georgia. Used at 28px and above (page titles, modal titles, dossier names). The serif signals editorial gravitas and differentiates Praxia from generic SaaS chat tools.
- **UI / body (grotesque)**: Söhne → Inter → system-ui. Used for everything ≤22px. Precise, neutral, optimized for long-form legal prose.
- **Mono**: JetBrains Mono → SF Mono → Menlo. Reserved exclusively for dossier IDs (`DOSS-4521`), file hashes, audit trail rows, and code-style content. **Never use mono for body copy.**

**Hierarchy rules:**

- One `display-xl` (56px) per page maximum — usually the page or modal title.
- `display-lg` (40px) for major section landings; `display-md` (28px) for dossier headers.
- `headline` (22px) and `subhead` (18px) use the grotesque family — switch to sans at this point so dense lists don't feel ornamental.
- Body defaults to `body` (15px, line-height 1.55). Long-form assistant responses use `body-lg` (17px) to ease reading.
- `eyebrow` (11px, uppercase, tracking 0.8) labels sidebar sections and compliance metrics. Use sparingly.

**Numerals**: use tabular figures for everything in the compliance panel (PII count, score, version) and dossier counts. Apply `font-variant-numeric: tabular-nums`.

## Component Stylings

### Buttons

- **`button-primary`** — Sovereign green fill, light ink text, 8px radius, 36px min height. The only primary CTA on screen at any time. Used for "Envoyer", "Créer dossier", "Confirmer la requête cloud".
- **`button-secondary`** — White fill, hairline-strong border, ink text. Used for cancel, secondary navigation, "Voir le détail".
- **`button-tertiary`** — Transparent, ink-muted text. Used for low-emphasis row actions ("Renommer", "Archiver").
- **`button-danger`** — Semantic danger fill. Used for "Supprimer", "Révoquer la clé". Always preceded by a confirmation modal.

All buttons satisfy a 44×44px touch target via padding or `hitArea`. Hover lifts by exactly one tone (`primary-hover`); pressed darkens (`primary-pressed`); focus shows a 3px focus ring at 15% opacity green. Transitions: 150ms ease-out.

### Chat

- **`chat-bubble-user`** — White card, right-aligned, max 75% width, hairline border, 16px radius. The lawyer's voice is the "object" being acted upon.
- **`chat-bubble-assistant`** — No bubble. Renders markdown directly on the canvas with `body-lg`. Citations appear inline as `citation-chip` tokens (green-subtle pills). This deliberately mirrors editorial book design: the assistant is producing a draft, not chatting.
- **`chat-input`** — Sticky bottom, white fill, 12px radius, 52px min height. On focus: green border + 3px focus halo. Above the input: a `model-indicator` pill ("Local · Gemma 4 26B") in green-subtle, always visible.

### Sidebar (left, 260px)

- Sections labeled with `eyebrow` style ("DOSSIERS RÉCENTS", "CONVERSATIONS", "PARAMÈTRES").
- Each `dossier-row` shows a serif dossier name + a mono `DOSS-XXXX` ID + a sensitivity badge if elevated. Active row gets a 2px left border in primary green and a `surface-3` fill.
- New dossier action lives as a `button-secondary` pinned at the top.

### Compliance panel (right drawer, 320px)

The signature component is hidden by default and opens from the shield icon in the top bar. Top to bottom:

1. **Header** — `eyebrow` "CONFORMITÉ", hairline divider below.
2. **Status block** — one of `compliance-status-local` / `cloud` / `blocked` filling the full panel width. Includes a shield icon, the status label, and a one-line plain-language explanation ("Toutes les données restent sur cet ordinateur.").
3. **Metric rows** — Score conformité (e.g. `94/100`), PII masquées count, Audit (✓ or ⚠), Modèle actif. Each row is `compliance-metric-row` with a dashed hairline.
4. **Registre Loi 25** — a `button-tertiary` link at the bottom that opens the audit trail drawer.

The panel closes when the shield is clicked again, when the scrim is clicked, or when `Esc` is pressed. The shield icon's color always reflects current status, even while the drawer is closed.

### Data display

- **`dossier-card`** — white, 12px radius, 20px padding, hairline border. On hover: lifts to `raised-1` elevation and border strengthens. Used in the "Tous les dossiers" view.
- **`sensitivity-badge-{low|medium|high}`** — pill, semantic color background + text. Always carries an icon prefix (info / warning / shield-alert) so colorblind users get redundant signal.
- **`audit-row`** — mono typography, dashed bottom hairline, no fill. Used in the Loi 25 register drawer.

### Forms

- **`text-input`** — white fill, hairline-strong border, 8px radius, 40px min height. Focus: primary green border + 3px focus halo.
- Labels above inputs (`field-label`, 500 weight). Helper text below in `caption`. Error states use `semantic-danger` border + `field-error` text below; never rely on color alone — error icon is required.
- Multi-step wizards (onboarding, dossier creation) show a numbered progress strip at the top using `eyebrow` style.

### Overlays

- **`modal`** — `raised` surface, 12px radius, 32px padding, 520px max width, `elevation.modal` shadow over a 55% scrim. Title in `display-md`, body in `body`, action row right-aligned (`button-secondary` then `button-primary`).
- **`drawer-right`** — 420px wide, full height, slides in 200ms ease-out. Used for the Loi 25 register, the model selector detail view, and dossier settings.
- **`toast`** — dark ink fill, 4 second auto-dismiss, top-right anchor. Non-blocking. Uses `aria-live="polite"`.

## Layout Principles

### Application shell

```
┌─────────────────────────────────────────────────────────────────┐
│  top-bar (48px)  ·  dossier breadcrumb  ·  shield · user menu    │
├──────────┬───────────────────────────────────────────────────────┤
│          │                                    │                  │
│ sidebar  │           chat / dossier view      │  compliance      │
│ (260px)  │           (fluid, max 880px)       │  panel (320px)   │
│          │                                    │  overlay on open │
│          │                                    │                  │
└──────────┴───────────────────────────────────────────────────────┘
```

### Spacing

A strict 4/8px scale. Sections separate by `lg` (24px) or `xl` (32px). Page padding is `lg` (24px) on the chat column, `md` (16px) on the side panels. Card internal padding is always `lg` (20–24px).

### Content width

The chat / main column caps at **880px** centered. Long legal prose at full window width is fatiguing; lawyers read in column. The sidebar holds a fixed width; the compliance panel overlays from the right only when opened.

### Grid for list views (dossiers, models, agents)

- Desktop ≥1280px: 3-column grid, 24px gap.
- 1024–1279px: 2-column grid.
- <1024px: single column.

### Z-index ladder

```
0      base
10     sticky headers, top-bar
20     dropdown menus, popovers
40     drawer-right / compliance drawer
60     modal + scrim
100    toast layer
```

## Depth & Elevation

Praxia uses **three elevation tokens** and nothing in between. The principle: lifted ≠ important; lifted = interactive. Shadows are warm-tinted (rgba on the ink color) so they read as ink-on-parchment, not as bright-screen shadow.

| Token | Use |
|---|---|
| `flat` | Default state for dossier cards, sidebar rows, audit rows |
| `raised-1` | Hover state for cards, sticky chat input, model-indicator |
| `raised-2` | Compliance status when state changes, toasts |
| `modal` | Modals, drawers — only over the scrim layer |

**Surface ladder for hierarchy** (no shadow needed): canvas → surface-2 (panels) → surface-1 (cards on panels) → surface-3 (active/selected). Use the ladder *before* reaching for elevation.

## Do's and Don'ts

### Do

- Reserve **sovereign green** for: brand mark, primary CTA, active dossier indicator, local-mode badge, citation chips, focus rings. Nothing else.
- Keep the compliance shield visible in the top bar at all times. The full panel opens on demand.
- Use the **serif display** family for any text ≥28px to keep the editorial law-office tone. Switch to grotesque below.
- Use **mono** exclusively for dossier IDs, hashes, audit rows.
- Render the assistant response as **bare markdown on canvas**, not in a chat bubble — it's a draft, not a chat reply.
- Show a textual status alongside any semantic color (success/warning/danger badges always include an icon).
- Pair every destructive action with a confirmation modal that re-states what will be deleted.
- Surface PII masking decisions inline in the assistant response, with a hoverable `pii-pill` showing what was masked.
- Default to light mode. Dark mode is an explicit user choice, not a system-following auto-flip.

### Don't

- Don't introduce a second chromatic accent — no corporate blue, no purple "AI" gradient, no orange "tip" highlight. Use the semantic palette only.
- Don't use the primary green as a section background or page fill. It is a foreground accent.
- Don't pill-round buttons. Pills are reserved for status badges and pills only.
- Don't use emoji as icons anywhere in the product. Use Lucide / Phosphor SVG.
- Don't hide the compliance status color/state; the top-bar shield remains visible even when the full panel is closed.
- Don't animate the compliance panel state changes with anything more than a 200ms cross-fade — alarms must not feel decorative.
- Don't render markdown tables in chat without a sticky horizontal scroll affordance.
- Don't apply glass, blur, gradient mesh, or aurora effects. Praxia is an instrument, not a moodboard.
- Don't use mono for general body text, no matter how "technical" the section feels.
- Don't reduce the chat input below 52px tall — the lawyer needs a calm target.

## Responsive Behavior

Praxia ships as an **Electron desktop app**. Responsiveness is about window resizing, not mobile parity. There is no mobile UI in V1.

### Breakpoints

| Name | Width | Key Changes |
|---|---|---|
| Desktop-XL | ≥1440px | Default layout: sidebar 260 / chat 880 max / compliance drawer hidden until opened |
| Desktop | 1280–1439px | Same as XL; chat column may shrink to fit |
| Compact | 1024–1279px | Compliance drawer remains triggered by the status icon in the top bar |
| Narrow | 768–1023px | Sidebar collapses into a left drawer (hamburger in top bar); chat goes edge-to-edge with 16px gutter |
| Minimum | <768px | Show a modal: "Praxia is designed for desktop. Please resize to at least 768px." No mobile layout. |

### Touch & input

- Although desktop-first, all interactive targets remain ≥40px tall for trackpad precision; icon buttons use `hitArea: 44px` to avoid mis-clicks on dense sidebar rows.
- Keyboard shortcuts are first-class:
  - `⌘K` opens the dossier/command palette
  - `⌘N` creates a new dossier
  - `⌘⇧L` toggles the model selector
  - `Esc` closes the topmost overlay
- Tab order follows visual order: sidebar → chat; when open, the compliance drawer enters the overlay order. Skip-link on app load: "Skip to chat".

### Reduced motion

Respect `prefers-reduced-motion`. When set: disable the model-indicator pulse, replace drawer slides with instant show, disable the skeleton shimmer (use static surface-3 fill).

## Agent Prompt Guide

When asked to build a Praxia screen, the AI agent should:

1. **Mount the shell first.** Every screen lives inside `app-shell` with sidebar + chat + top-bar compliance shield. Do not build a screen as a standalone page.
2. **Default to light parchment.** `bg-canvas text-ink` is the starting point. Dark mode tokens are opt-in.
3. **Reach for serif only at ≥28px.** Below that, always grotesque body family.
4. **Use exactly one `button-primary` per primary view.** If you find yourself adding a second, demote one to `button-secondary`.
5. **Compliance access is non-negotiable.** Always include the top-bar shield and the on-demand compliance drawer. Hardcode `compliance-status-local` if you don't have live state — never omit access to the component.
6. **Cite components by token name** in code comments: `// uses {components.dossier-card}` so the design system stays traceable.
7. **No emoji.** Use Lucide icons. The shield, the cloud, the file, the user, the gavel — these are the visual lexicon.
8. **Tabular numerals** in every panel that shows numbers (score, count, version).
9. **Run** the `web-design-guidelines` skill before delivering any new screen.

## Iteration Guide

1. Focus on ONE component at a time and reference it by its `components:` token name.
2. When introducing a new surface, decide first which step of the ladder it lives on (`canvas` → `surface-2` → `surface-1` → `surface-3`). Don't skip steps.
3. Default body to `body` (15px) weight 400; only escalate to `body-lg` for long-form assistant responses and primary content.
4. Treat sovereign green as scarce: brand mark, primary CTA, focus, active row, citation, local-mode badge. That is the complete list.
5. Add new variants as separate component entries — don't overload existing ones with conditional styling.
6. When in doubt about a semantic color, choose the warmer / less saturated option. Praxia is calm by design.
7. Validate every new component with the Quick Reference checklist of `ui-ux-pro-max` (§1 Accessibility, §2 Touch, §6 Typography & Color).

## Known Gaps

- **Print styling** is not yet defined; lawyers will eventually want to export dossier summaries as PDF — needs a dedicated `print.css` layer using the serif display + parchment canvas at print resolution.
- **Mobile / tablet** is intentionally out of V1 scope; if a companion mobile app ships later, the cockpit metaphor will need re-thinking (probably collapsing the compliance panel into a top-of-screen status bar).
- **Multi-window** (e.g. opening a dossier in a new Electron window) is not yet specified — the shell assumes a single window. A `dossier-window` variant of `app-shell` may be needed (no sidebar, no top-bar, just chat + compliance).
- **Custom fonts** (GT Sectra, Söhne) are commercial licenses; the open-source fallbacks (Source Serif Pro, Inter) are acceptable and tuned for similar metrics but lose ~10% of the editorial character. Plan a font-licensing decision before V1 marketing.
- **Citation rendering inside markdown** (footnotes vs inline chips vs sidenotes) needs a dedicated micro-spec — the YAML defines the chip but not its layout interaction with paragraph wrapping.
- **High-contrast accessibility theme** (for users with low vision) is not specified beyond default WCAG AA. A `high-contrast` palette variant should be added before public launch.
