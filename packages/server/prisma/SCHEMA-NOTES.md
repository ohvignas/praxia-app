# Schema notes — coexistence AnythingLLM ↔ Praxia

> Source : design doc §7 + plan 02. Ce document trace les conflits potentiels et les décisions prises au moment d'ajouter les tables Praxia au schéma Prisma hérité d'AnythingLLM v1.12.1.

## Tables AnythingLLM héritées (à conserver intactes ou enrichies)

| Table | Décision Praxia |
|---|---|
| `api_keys` | **Conserver tel quel** (clés API admin AnythingLLM). Notre clé Perplexity vit dans `praxia_api_key` (renommée pour éviter collision). |
| `workspace_documents` | Conserver intact. |
| `invites` | Conserver intact (peut servir au Mode Server multi-user). |
| `system_settings` | Conserver intact. On lit/écrit nos propres `cabinet_settings` à côté. |
| `users` | **Enrichir** — ajout colonnes Praxia : `cabinet_id`, `praxia_role`, `is_active`, `deactivated_at`, `email`, `full_name`, `last_active_at`. Le champ `role` AnythingLLM (`default`/`admin`/`manager`) reste, on ajoute `praxia_role` pour notre taxonomie (`admin`/`manager`/`lawyer`/`readonly`). |
| `recovery_codes`, `password_reset_tokens` | Conserver. |
| `document_vectors` | Conserver. |
| `workspaces` | **Enrichir** — ajout `case_file_id` (FK nullable) + `default_sensitivity`. |
| `workspace_threads`, `workspace_chats`, etc. | Conserver. |
| `cache_data`, `embed_*`, `event_logs`, etc. | Conserver. |

## Conflits de naming résolus

| Concept design doc | Nom Prisma utilisé | Raison |
|---|---|---|
| `user` (Identité Praxia) | enrichissement de `users` | Évite duplication. La FK `cabinet_id` lie l'user existant au cabinet. |
| `api_key` (clé Perplexity) | `praxia_api_key` | `api_keys` existe déjà côté AnythingLLM avec un autre rôle. |
| `device` | `praxia_device` | `desktop_mobile_devices` existe côté AnythingLLM (browser-extension), notre concept est différent (machine signée par un user au sein d'un cabinet). |
| `message` (§7.3) | n/a | AnythingLLM utilise `workspace_chats` pour les messages. On l'enrichit pas en V1, l'audit log capture déjà l'info. |
| `document` (§7.3) | n/a | `workspace_documents` couvre déjà. |

## Conventions de naming Praxia

- Snake_case pour les modèles (cohérent avec AnythingLLM).
- Préfixe `praxia_` quand un nom est déjà utilisé côté AnythingLLM ou risque de l'être (`praxia_api_key`, `praxia_device`).
- Pas de préfixe pour les noms uniques (`cabinet`, `case_file`, `audit_log`, etc.).
- FK suffixées `_id` (ex: `cabinet_id`, `case_file_id`).
- Enums encodés en `String` (SQLite Prisma ne supporte pas les enums natifs) avec commentaire listant les valeurs autorisées.

## Append-only & Merkle chain

`audit_log` : aucun mécanisme natif Prisma/SQLite pour empêcher UPDATE/DELETE.
- Application : aucun `update` ni `delete` sur `audit_log` dans le code applicatif.
- Plan 07 ajoutera le check d'intégrité Merkle (`prev_log_hash` / `entry_hash`).
- Plan 08 ajoutera SQLCipher + permissions read-only sur le journal au niveau OS si possible.

## Encryption au repos

Toutes les colonnes "sensibles" (`client_name`, `prompt_excerpt`, `response_excerpt`, etc.) sont **stockées en clair côté Prisma** mais **la base entière est chiffrée par SQLCipher** (Plan 08). C'est intentionnel : on garde la simplicité Prisma, et la confidentialité passe par le chiffrement disque.

## Indexes (§7.7)

8 indexes additionnels gérés via `@@index([...])` Prisma. Le partial index `cloud_sync_pending_idx` (WHERE status = 'pending') n'est pas supporté nativement par Prisma → on ajoutera un index simple sur `(status, attempts)` qui couvre 95 % du besoin, et un `WHERE` dans la requête.

## Version Prisma (mismatch à surveiller)

- **`packages/server/package.json`** déclare `prisma@5.22.0` + `@prisma/client@5.22.0` (Praxia workspace).
- **`packages/shared/server/package.json`** (hérité AnythingLLM) déclare encore `prisma@5.3.1` + `@prisma/client@5.3.1`.

Aujourd'hui ce n'est pas bloquant : `pnpm-workspace.yaml` ne référence que `packages/*`, donc le workspace `@praxia/server` (5.22) gère les migrations et la génération du client. Le `package.json` hérité dans `server/` n'est jamais utilisé tant qu'on n'a pas réveillé le runtime AnythingLLM (Plan 27+ ou Plan 34 Docker).

**À aligner avant Plan 27** : bumper `prisma`/`@prisma/client` à `5.22.0` (ou la version Praxia courante) dans `packages/shared/server/package.json` au moment où on attaque le runtime, et vérifier qu'aucune syntaxe du schéma n'est rejetée par la version inférieure. Les migrations générées en 5.22 restent applicables par des versions plus récentes (forward-compat), mais 5.3 → 5.22 = saut de 19 versions mineures, à valider en intégration.

**Trace de la décision** : commit `a405977` (« feat(db): add Praxia models … ») a introduit le decoupling.
