# @praxia/storage

Module Praxia couche 1 — chiffrement at-rest SQLCipher AES-256.

## API

```ts
import { deriveKey, generateSalt, createEncryptedDb, openEncryptedDb } from "@praxia/storage";

// 1. Au 1er setup : générer un sel pour ce device + dériver la clé
const salt = generateSalt();             // 16 octets aléatoires
const key = deriveKey(passphrase, salt); // PBKDF2 SHA-256 256k iter → 32 octets

// 2. Créer la DB chiffrée
const db = createEncryptedDb({ path: "/home/user/.praxia/data.db", key });
db.exec("CREATE TABLE secrets (data TEXT)");
db.prepare("INSERT INTO secrets VALUES (?)").run("PII content");
db.close();

// 3. Ré-ouvrir plus tard avec la même clé
const db2 = openEncryptedDb({ path: "/home/user/.praxia/data.db", key });
// Mauvaise clé → PraxiaEncryptionError
```

## Garanties

- **Chiffrement AES-256** (mode CBC) via SQLCipher, transparent pour les
  requêtes SQL. Toutes les écritures et lectures passent par la couche
  de chiffrement.
- **Fail-secure** : `openEncryptedDb` refuse de retourner une instance
  si la clé est mauvaise ou si le fichier est en clair. Pas de fallback.
- **Forensic-safe** : un `strings data.db` ne révèle aucun contenu
  applicatif ni le header SQLite (`SQLite format 3` absent).
- **Rotation de clé** via `rekey(db, newKey)` (PRAGMA rekey).
- **Migration plain → encrypted** via `migratePlainToEncrypted({ source, target, key })` :
  copie table-par-table en transaction.

## Procédure recovery + rotation

1. **Récupérer le sel** depuis le Keychain OS (Plan 09 : `device.salt_for_case_ref_hash`).
2. **Dériver la clé** depuis la passphrase BIP39 24 mots de l'utilisateur :
   `deriveKey(mnemonic, salt)`.
3. **Tester l'ouverture** : `openEncryptedDb({ path, key })`. Si OK → recovery réussi.
4. **Pour la rotation** : générer un nouveau sel + nouvelle passphrase, dériver
   la nouvelle clé, appeler `rekey(db, newKey)`, puis stocker le nouveau sel
   dans le Keychain.

## Dette technique

- [ ] **Adapter Prisma** : Prisma 5+ supporte les driver adapters mais
  l'intégration avec `better-sqlite3-multiple-ciphers` nécessite un
  refactor du schéma partagé. Reporté à Plan 27 (server runtime).
- [ ] **Backup chiffré incremental** : la lib supporte `db.backup()` mais
  on n'a pas encore de scheduler côté app.
- [ ] **Argon2** comme alternative à PBKDF2 pour la dérivation depuis
  passphrase faible (BIP39 est haute entropie donc PBKDF2 suffit).

## Tests

```bash
pnpm --filter @praxia/storage test  # 21 tests Vitest avec vraie DB SQLite chiffrée
```
