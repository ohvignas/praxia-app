# @praxia/audit

Module Praxia couche 6 — journal d'audit append-only avec chaîne de hash Merkle simple pour détecter toute modification a posteriori.

## API

```ts
import { AuditLogger, verifyChain, exportSyndicResponse } from "@praxia/audit";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const logger = new AuditLogger(prisma);

// Appender une entrée (transactionnel, prev_log_hash + entry_hash calculés)
await logger.log({
  user_id: 42,
  action_type: "chat",
  tokens_in: 100,
  tokens_out: 200,
});

// Vérifier l'intégrité de toute la chaîne
const result = await verifyChain(prisma);
if (!result.ok) {
  console.error(`Tampering détecté sur ${result.failedId}: ${result.reason}`);
}

// Export pour réponse syndic / registre Loi 25
const bundle = await exportSyndicResponse(prisma, {
  from: new Date("2026-01-01"),
  to: new Date("2026-12-31"),
});
// bundle.csv + bundle.integrityReportJson
```

## Garanties

- **Append-only** au niveau applicatif : aucune méthode `update`/`delete` exposée.
  La sécurité réelle (interdire `UPDATE` au niveau SQL) viendra du Plan 08
  (SQLCipher + permissions OS).
- **Tamper-evident** : toute modification d'un champ casse `entry_hash`, ce qui
  casse `prev_log_hash` de l'entrée suivante → toute la chaîne après le point
  de tampering devient invalide.
- **Sérialisation** : `log()` chaîne les appels concurrents via une promise
  chain interne, garantissant que chaque entrée lit le hash le plus récent
  avant de calculer le sien.
- **Cache du dernier hash** : après le 1er `log()`, le hash en mémoire évite
  un round-trip DB par appel. Idempotent : `invalidateCache()` force la
  relecture (utile après restauration de backup).

## Architecture

```
log() ──► chain (FIFO) ──► doLog() ──► $transaction ──► findFirst+create ──► row
                                                 │
                                                 └─► cache last entry_hash
```

## Dette / À faire

- [ ] **Test E2E avec vraie DB Prisma** (`plan-07b`) — nécessite soit un
  schéma Prisma standalone côté `@praxia/audit` (duplication), soit de rendre
  le `url` env-driven dans le schéma partagé (touche le runtime legacy
  AnythingLLM, reporté à Plan 27).
- [ ] **Export PDF** (registre Loi 25, réponse syndic) — `plan-07b`. Lib à
  choisir : `pdfkit`, `pdf-lib`, ou `puppeteer-core` pour du HTML→PDF.
- [ ] **Append-only au niveau SQL** — Plan 08 ajoutera des triggers SQLite
  qui rejettent les UPDATE/DELETE sur `audit_log`.
- [ ] **Verify incrémental** — pour > 100k entrées, persister le dernier
  state vérifié et ne re-vérifier que les nouvelles entrées.
- [ ] **Genesis signature** — signer la 1re entrée avec une clé hardware
  (couche 9 ?) pour ancrer la chaîne hors de la DB elle-même.

## Tests

```bash
pnpm --filter @praxia/audit test          # 32 tests Vitest (mocks Prisma)
pnpm --filter @praxia/audit test:coverage # avec rapport de couverture
```
