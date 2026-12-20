# @praxia/legal-api-contract

Contrat v1 de l'API juridique serveur. Module pur (seule dépendance runtime : `zod` ; le jeton utilise `node:crypto`).

## Exports

- Schémas v1 (requêtes/réponses, erreurs, `buildV1Schemas`, limites) : `src/v1.ts`, `src/legal-enums.ts`.
- `parseV1` / `sanitizeIssues` : validation sans écho de l'entrée.
- Identifiants officiels (`isOfficialIdent`, schémas par scheme) : `src/official-ids.ts`.
- Configuration : `LegalApiLimitsSchema` / `LegalApiLimitsEnvSchema` (plafonds, dont `kMax` et `linksMax`), `LegalApiEndpointConfigSchema` (https ; http uniquement en boucle locale ; pas d'identifiants dans l'URL), `LegalApiTokenConfigSchema` / `LegalApiTokenConfigEnvSchema`, `LegalApiKeyringSchema` (variable d'environnement `kid1:<base64url>,kid2:<base64url>` ; le premier kid est le kid courant ; clés de 32 octets minimum).
- `errorCodeOf(issues)` : `unsupported_jurisdiction` si `jurisdiction` a une valeur autre que `FR` (`invalid_literal`), sinon (dont juridiction absente) `invalid_request`.
- Jeton de licence : `LegalApiTokenPayload`, `LegalApiTokenConfigSchema`, `legalSubjectOf`, `signLegalApiToken`, `verifyLegalApiToken` (aussi via `@praxia/legal-api-contract/token`).

## Identifiants : contrôle de forme, pas de lexique

Les identifiants officiels (`get`) et les clés de `links.id` (`<source>:<queue>`, par exemple `legi:LEGITEXT000006072050/L1234-5`, `judilibre:<id>`, `ecli:ECLI:FR:...`) sont validés sur leur forme, pour empêcher qu'un nom ou une phrase soit envoyé au serveur. Risque résiduel connu : un nom écrit dans la forme d'un BOI (`BOI-JEAN-DUPONT-20200101`) ou d'un `acco`/`qe` à majorité de chiffres (`Dupont123456`) passerait ; la forme seule ne peut pas l'exclure. Autres risques résiduels : un ELI `/eli/loi/2020/<texte libre>` passe le contrôle de forme ; les clés opaques de `links.id` ne sont contrôlées que sur la forme (par exemple `notes:JeanDupont1` passe). Le serveur répond simplement `notFound` ; la vraie barrière est le filtre de sortie côté application (egress).

## Journal sans contenu

`LegalApiLogRecordV1` (strict) et `buildLogRecord(request, license, logKey)` : route, statut, durée, compteur, version de base, code d'erreur, plus deux empreintes HMAC-SHA256 sous une clé de journal (`logKey`, 32 octets minimum) : `querySha256` (requête) et `licenseIdHash` (sujet du jeton). Jamais le texte de la requête, ni la réponse, ni l'email, le nom ou la clé de licence. Fonction pure ; les erreurs ne reprennent aucune valeur d'entrée.

- Les enregistrements ne se produisent QUE par `buildLogRecord` : le schéma seul ne distingue pas un `sub` brut de son empreinte (22 caractères base64url dans les deux cas).
- `logKey` est une clé dédiée, distincte du trousseau de jetons et de la clé « sujet » du portail.
- `durationMs` est arrondi puis borné à 0..600000 ; `status` reste strict (une valeur invalide lève). L'appelant enveloppe la journalisation dans un try/catch : un échec de journal ne doit jamais faire échouer une requête.

## Jeton `legal-api`

Format : `pla1.<kid>.<base64url(payload)>.<base64url(HMAC-SHA256)>`, durée de vie max 15 min.

**Le jeton est SIGNÉ (HMAC-SHA256) mais PAS chiffré** : sa charge utile est lisible par quiconque détient le jeton. Elle ne contient donc aucune donnée personnelle, uniquement :

- `sub` : sujet opaque = `legalSubjectOf(licenseId, subjectKey)`, soit le HMAC de l'identifiant de licence sous la clé « sujet » du portail (22 caractères). Stable par licence, non réversible sans cette clé.
- `aud` (`legal-api`), `iat`, `exp`, `plan`.

Jamais d'email, de nom ni de clé de licence.

### Configuration

`LegalApiTokenConfigSchema` (strict) : `ttlSec` (60..900, défaut 900) et `skewSec` (0..300, défaut 60). `signLegalApiToken(p, key, maxTtlSec)` refuse `exp - iat > maxTtlSec`, `maxTtlSec > 900` et `exp <= iat` ; `verifyLegalApiToken(token, keys, nowSec, skewSec, maxTtlSec)` renvoie `ttl_too_long` dans ce cas.

`nowSec` est en secondes (epoch), pas en millisecondes. `skewSec` et `maxTtlSec` doivent provenir de `LegalApiTokenConfigSchema` : `verifyLegalApiToken` lève une erreur de configuration si un paramètre de temps n'est pas un entier valide (jamais d'acceptation silencieuse). `plan` est un identifiant borné (`^[a-z0-9_-]{1,32}$`), pas du texte libre ; `legalSubjectOf` refuse un identifiant de licence vide.

### Clés et rotation

La clé HMAC (32 octets minimum) est partagée entre le portail (émetteur) et l'API (vérificateur). Une clé plus courte est refusée à la signature et ignorée à la vérification (`unknown_kid`). Le `kid` respecte `^[A-Za-z0-9_-]{1,32}$` (pas de point).

Rotation : ajouter le nouveau `kid` côté API d'abord, puis côté portail, attendre la durée de vie du jeton (TTL), puis retirer l'ancien `kid`.
