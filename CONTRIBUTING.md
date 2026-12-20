# Contribuer à Praxia

Merci de votre intérêt. Ce dépôt est une **publication** du code de l'application : la source de travail de l'équipe
est un dépôt privé, d'où repart chaque version publiée ici.

## Comment une contribution est traitée

1. Vous ouvrez une pull request sur ce dépôt.
2. Elle est relue ici. Si elle est retenue, son diff est **reporté à la main** dans le dépôt privé, puis il revient
   dans ce dépôt à la prochaine publication (l'historique de ce dépôt est un commit par publication).
3. Votre pull request est alors fermée avec un renvoi vers la version qui contient votre changement. Votre nom est
   conservé dans la mention `Signed-off-by` du commit privé.

Ne comptez donc pas sur une fusion directe de la branche : c'est voulu, pour n'avoir qu'une seule source de vérité.

## Avant d'ouvrir une pull request

- Un changement par pull request, avec le test qui l'accompagne.
- `pnpm lint`, `pnpm typecheck` et `pnpm test` passent sur les paquets touchés.
- Interface : suivre `DESIGN.md`. Pas de couleur écrite en dur, pas de composant réinventé quand shadcn/ui en fournit un.
- Pas de secret, pas de donnée réelle de client ou de tiers dans le code, les tests ou les captures.
- Commits en Conventional Commits (`feat:`, `fix:`, `docs:`...).

## Certificat d'origine du développeur (DCO)

Chaque commit porte une ligne `Signed-off-by: Prénom Nom <adresse>` (`git commit -s`). Elle atteste que vous avez
le droit de soumettre ce code, selon le texte du [Developer Certificate of Origin 1.1](https://developercertificate.org/).

## Cession du droit de relicencier

Le code est publié sous AGPL-3.0-or-later. Pour garder la liberté de faire évoluer la licence (par exemple proposer
une licence commerciale à un cabinet qui ne peut pas accepter l'AGPL), **en signant votre commit** vous acceptez aussi
ceci :

> Vous conservez la propriété de votre contribution. Vous accordez à ILLITH GROUP, éditeur de Praxia, une licence mondiale,
> perpétuelle, irrévocable, gratuite et non exclusive pour utiliser, modifier, publier et **redistribuer votre
> contribution sous toute licence**, libre ou non, y compris sous une autre que l'AGPL. Vous garantissez que vous
> êtes l'auteur de la contribution ou que vous avez le droit de la soumettre ainsi (notamment, que votre employeur ne
> détient pas de droits sur elle).

Si vous ne pouvez pas accepter cette clause, n'ouvrez pas de pull request : écrivez-nous plutôt pour en discuter.

## Failles de sécurité

Pas de ticket public : voir [SECURITY.md](SECURITY.md).
