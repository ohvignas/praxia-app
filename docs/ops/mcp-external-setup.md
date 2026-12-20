# MCP cabinet — configuration externe (Cursor, Claude Desktop)

Serveur MCP first-party **lecture seule** par défaut : clients, affaires, emails locaux chiffrés (SQLCipher). Les tools d'écriture (`link_email_*`) ne sont **pas** documentés pour usage externe.

## Prérequis

1. **Praxia déverrouillée** au moins une fois (Touch ID) — la clé `PRAXIA_DB_KEY` est dérivée du coffre.
2. Chemins macOS typiques :
   - **Données** : `~/Library/Application Support/@praxia/desktop/`
   - **Base** : `<PRAXIA_DATA_DIR>/praxia.db`
3. **Ne jamais committer** `PRAXIA_DB_KEY` dans un dépôt, un gist ou un ticket.

### Récupérer la clé (usage avancé, à vos risques)

La clé hex 64 caractères est injectée au backend au déverrouillage. Pour un usage externe temporaire :

1. Lancer Praxia en dev avec `pnpm dev:full` (génère `.env.local` avec `PRAXIA_DB_KEY`).
2. Ou lire la variable depuis l'environnement du process backend **sur votre machine uniquement** — ne la partagez pas.

## Binaire serveur

| Contexte | Chemin |
|----------|--------|
| App packagée | `/Applications/Praxia.app/Contents/Resources/mcp-cabinet/dist/server.js` |
| Dev (repo) | `packages/praxia-mcp-cabinet/dist/server.js` |

Build dev :

```bash
pnpm --filter @praxia/cabinet-data build
pnpm --filter @praxia/mcp-cabinet build
```

Script wrapper :

```bash
export PRAXIA_DATA_DIR="$HOME/Library/Application Support/@praxia/desktop"
export PRAXIA_DB_KEY="<64 hex — voir ci-dessus>"
chmod +x scripts/mcp/run-cabinet-mcp.sh
./scripts/mcp/run-cabinet-mcp.sh
```

## Exemple Cursor (`~/.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "praxia-cabinet": {
      "command": "node",
      "args": [
        "/Applications/Praxia.app/Contents/Resources/mcp-cabinet/dist/server.js"
      ],
      "env": {
        "PRAXIA_DATA_DIR": "/Users/VOTRE_USER/Library/Application Support/@praxia/desktop",
        "PRAXIA_DB_KEY": "REMPLACER_PAR_CLE_HEX_64",
        "PRAXIA_CABINET_ID": "cab-1"
      }
    }
  }
}
```

En développement, remplacez `command`/`args` par le chemin du repo ou utilisez `scripts/mcp/run-cabinet-mcp.sh`.

## Tools exposés (lecture)

| Tool | Description |
|------|-------------|
| `search_clients` / alias internes | Recherche clients |
| `get_client` | Détail + affaires |
| `search_affaires` / `chercher_dossier` | Recherche dossiers |
| `get_affaire` | Détail affaire + client parent |
| `list_affaire_pieces` | Métadonnées pièces (sans RAG) |
| `search_emails` / `chercher_emails` | Recherche fils email |
| `read_email_thread` / `lire_fil_email` | Messages (corps tronqués 4 000 car.) |
| `list_client_emails` / `list_affaire_emails` | Fils par client / affaire |
| `list_email_attachments` | PJ sans blob |

## Sécurité

- **Write tools off** : ne pas définir `PRAXIA_MCP_CABINET_WRITE=1` en usage externe.
- Isolation **mono-cabinet** : `PRAXIA_CABINET_ID=cab-1` (desktop).
- Corps email tronqués ; pas d'export bulk.
- Révoquer l'accès = retirer la clé de la config MCP + verrouiller Praxia.

## Agent Praxia (interne)

Dans l'app, activer le connecteur **« Données cabinet »** (menu + de l'assistant ou Réglages → Comptes connectés → MCP). Le backend injecte automatiquement `PRAXIA_DB_KEY`, `PRAXIA_DATA_DIR` et `PRAXIA_AGENT_MCP_CABINET=1`. Les outils natifs `chercher_emails` / `lire_fil_email` sont remplacés par le MCP.

## Accès SSE (localhost, recommandé)

Depuis **Réglages → Comptes connectés → Accès MCP** :

1. Déverrouillez Praxia.
2. Cliquez **Générer un token** (Bearer, révocable).
3. Activez **Autoriser les connexions SSE**.
4. Copiez l'URL et la configuration Cursor proposée.

| Paramètre | Valeur |
|-----------|--------|
| URL | `http://127.0.0.1:3001/v1/mcp/cabinet` |
| Auth | `Authorization: Bearer <token>` |
| Réseau | **localhost uniquement** |
| Écriture | **désactivée** (lecture seule) |

Exemple `~/.cursor/mcp.json` :

```json
{
  "mcpServers": {
    "praxia-cabinet": {
      "url": "http://127.0.0.1:3001/v1/mcp/cabinet",
      "headers": {
        "Authorization": "Bearer VOTRE_TOKEN"
      }
    }
  }
}
```

Prérequis : Praxia **ouverte et déverrouillée** (le backend local doit tourner). Révoquez le token depuis les réglages si un poste est compromis.

## Tester en dev

```bash
pnpm --filter @praxia/cabinet-data build
pnpm --filter @praxia/mcp-cabinet build
pnpm dev:full
```

Puis dans l'app : Réglages → Comptes connectés → MCP → générer token + activer SSE, ou copier la config **stdio** (sans afficher la clé DB dans l'UI).

Voir ADR-027 dans [TECH-SPEC.md](../TECH-SPEC.md).
