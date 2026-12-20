# Pages Settings — design override

S'applique à : `/settings/profile`, `/settings/company`, `/settings/email`, `/settings/notifications`.

## Anatomie générique

```
┌──────────────────────────────────────────────────────────────┐
│  PageHeader                                                   │
│  H1 + sous-titre                                              │
├──────────────────────────────────────────────────────────────┤
│  Sections en Cards (1-3 cards selon page)                     │
│  ┌──────────────────────────────────────────────────────┐    │
│  │ <Card>                                                │    │
│  │   <CardHeader> Titre + description courte             │    │
│  │   <CardContent> Form (inputs)                         │    │
│  │   <CardFooter> Bouton Enregistrer (right-aligned)     │    │
│  │ </Card>                                               │    │
│  └──────────────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────┘
```

## PageHeader settings

```tsx
<div className="space-y-1">
  <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
  <p className="text-sm text-muted-foreground">{description}</p>
</div>
```

## Card section

```tsx
<Card>
  <CardHeader>
    <CardTitle>{sectionTitle}</CardTitle>
    <CardDescription>{sectionDescription}</CardDescription>
  </CardHeader>
  <CardContent className="space-y-4">
    {/* form fields */}
  </CardContent>
  <CardFooter className="border-t pt-6">
    <Button type="submit" className="ml-auto">Enregistrer</Button>
  </CardFooter>
</Card>
```

Sépare visuellement le bouton d'action avec une `border-t` au CardFooter.

## Form fields layout

- **Labels visibles** au-dessus des inputs (jamais placeholder-only)
- **Helper text** en `text-xs text-muted-foreground` SOUS l'input quand utile
- **Champs sur 2 colonnes** (`grid grid-cols-2 gap-4`) seulement quand sémantiquement liés (Prénom + Nom, Code postal + Ville)
- **Champs longs** (notes, textarea) : full-width

## Container width

`max-w-3xl` (Pattern C du MASTER.md). Pas full-width sur les pages settings — meilleure lisibilité.

```tsx
export default function Page() {
  return (
    <div className="max-w-3xl space-y-6">
      {/* PageHeader + Cards */}
    </div>
  )
}
```

## Pages spécifiques

### `/settings/profile`
- Card "Informations personnelles" : firstName, lastName, phone (optionnel), email (read-only avec helper "Pour changer l'email, contacte le support")
- Card "Email de réponse préfecture" : replyEmail

### `/settings/company`
- Card "Identité société" : companyName, siret, operatorReference (FR+13)
- Card "Adresse" : address (textarea), city, postalCode (full address)
- Card "Assurance" : insuranceReference

### `/settings/email`
- Card "Configuration SMTP" (Phase 8 viendra brancher nodemailer)
- V1 : juste les champs platformSender, replyToEmail, internalCopyEmail, senderName

### `/settings/notifications`
- Stub V1 (cf. pattern stub-empty)
- Phase future : toggle preferences (email pour réponse préfecture, alerte préavis, etc.)

## Anti-patterns à éviter

- ❌ Form full-width sur écran large → labels et inputs trop éloignés
- ❌ Bouton "Enregistrer" en haut → l'utilisateur ne sait pas quand le presser
- ❌ Multiple boutons sur la même ligne → confusion (séparer "Annuler" et "Enregistrer" par flex)
- ❌ Réinitialiser le form au succès → frustrant si l'utilisateur veut continuer à éditer
- ❌ Pas de toast après enregistrement → l'utilisateur ne sait pas si ça a marché
