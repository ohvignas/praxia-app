# Praxia Link — runbook hôte / clients (LAN v1)

Permet à un cabinet de centraliser **données + IA** sur un **Mac hôte** (Studio, tour GPU) et d'y connecter des **postes clients** (même app Electron, mode thin). Trafic chifré HTTPS sur le réseau local ; **aucune** exposition Internet publique.

**v1 = LAN cabinet uniquement** : 2 Mac sur le **même WiFi/réseau**, appairage par **code à 8 caractères**, certificat auto-signé + pinning SPKI. **Rien à installer** (pas de Tailscale, pas de VPN).

> **v2 (à venir)** : accès distant zéro-install via Tailscale embarqué (`tsnet` sidecar) + découverte portail. Le code Tailscale-CLI existant est conservé mais masqué dans l'UI v1 (badge « Accès distant — bientôt »).

**Spec :** [docs/superpowers/specs/2026-07-08-praxia-link-design.md](../superpowers/specs/2026-07-08-praxia-link-design.md)  
**Plan :** [docs/superpowers/plans/2026-07-08-praxia-link.md](../superpowers/plans/2026-07-08-praxia-link.md)

---

## Prérequis

| Élément | Hôte | Client |
|---------|------|--------|
| macOS | 12+ | 12+ |
| Praxia | build avec Praxia Link | idem |
| Réseau | **Même WiFi / sous-réseau LAN** que les clients | idem |
| Tailscale | **Non requis en v1** | **Non requis en v1** |
| Licence Praxia | siège hôte (abonnement Stripe `sub`) | **siège distinct** du même abonnement (`sub` identique) |

Les deux Mac doivent pouvoir se joindre en TCP sur le port Link (défaut **8443**). Pas de NAT / port forwarding Internet.

---

## Architecture (rappel)

- Le backend cœur écoute **uniquement** `127.0.0.1:3001` (inchangé).
- L'hôte expose un **Link Gateway LAN** :
  - HTTPS sur l'**IP LAN détectée** (ex. `192.168.1.50:8443`)
  - Certificat auto-signé ; le client épingle l'empreinte SPKI à l'appairage
  - Reverse-proxy vers `127.0.0.1:3001`
  - **Jamais** d'écoute sur `0.0.0.0` — bind explicite uniquement
- Les clients n'exécutent **pas** Ollama ni backend local ; `resolveBridge()` pointe vers l'URL hôte + token device.

---

## 1. Activer l'hôte (Mac puissant)

1. Lancer Praxia sur le Mac **hôte**.
2. **Déverrouiller** (Touch ID / phrase) — le backend et Ollama tournent localement.
3. Aller dans **Réglages → Comptes connectés → Praxia Link**.
4. Cliquer **Activer comme hôte cabinet**.
5. L'app détecte l'**IP LAN** (interface préférée, ex. Wi‑Fi `en0`) et le **port 8443** (modifiable).
6. Confirmer l'activation → le gateway LAN démarre sur `https://<ip-lan>:8443`.
7. Un **code d'appairage** (8 caractères) s'affiche — le communiquer au client (oral, message interne, etc.). Le code expire ; régénérer si besoin dans la même section.

### ⚠️ L'hôte doit rester déverrouillé

Les postes clients dépendent entièrement du backend hôte. Tant que Praxia est **verrouillée** sur l'hôte, le backend s'arrête → les clients perdent l'accès immédiatement.

- Garder Praxia **ouverte et déverrouillée** pendant les heures de travail du cabinet.
- Éviter la mise en veille agressive sur le Mac hôte (Réglages Système → Batterie / Écran).
- Bandeau UI hôte : « Clients connectés — maintenir Praxia ouverte ».

---

## 2. Appairer un poste client (onboarding)

Sur le **2ᵉ Mac** (poste client) :

1. Installer Praxia (même build que l'hôte).
2. Lancer l'onboarding :
   - **Compte** : activer la **licence** (même abonnement que l'hôte — le `sub` Stripe doit correspondre, sièges distincts OK).
   - **Mode d'utilisation** : choisir **Connecté au cabinet** (client thin — saute stockage, pack, modèle, recovery).
3. Saisir l'**URL hôte** : `https://<ip-lan-hôte>:8443` (ex. `https://192.168.1.50:8443`).
4. Saisir le **code d'appairage** (8 caractères) fourni par l'hôte.
5. Valider → Touch ID à la fin de l'appairage → session client ouverte.
6. Vérifier le bandeau : « Connecté à [nom hôte] · Données sur l'hôte du cabinet ».

### Certificat auto-signé (attendu)

L'avertissement certificat auto-signé est **normal** : Praxia épingle l'empreinte SPKI à l'appairage et valide chaque requête en interne. Si macOS ou un proxy bloque quand même la connexion :

- Vérifier que l'URL pointe bien vers l'**IP LAN** de l'hôte (pas `localhost` sur le client).
- Désactiver temporairement un proxy/VPN sur le client.
- En dernier recours : ré-appairer après régénération du certificat hôte (nouveau pin).

### Mode strict (approbation manuelle)

Si l'hôte a activé le **mode strict** :

- Le client affiche **« En attente d'approbation »** après l'appairage.
- Sur l'hôte : **Réglages → Comptes connectés → Praxia Link → Postes appairés** → approuver le poste.
- Une fois approuvé, le client peut utiliser le cabinet normalement.

---

## 3. Révoquer un poste client

Sur le **Mac hôte** :

1. **Réglages → Comptes connectés → Praxia Link**.
2. Table **Postes appairés** → sélectionner le poste.
3. Cliquer **Révoquer**.

Effet :

- Le token device est invalidé côté hôte (`link_paired_device` → `revoked`).
- Au prochain ping, le client reçoit **401** → écran bloqué / déconnecté.
- Le client peut aussi se **dés-appairer** depuis ses propres **Réglages → Comptes connectés → Praxia Link** (réinitialisation locale ; ne révoque pas côté hôte si le poste est encore actif — préférer la révocation hôte pour couper l'accès immédiatement).

---

## 4. Pare-feu macOS (hôte)

Si le pare-feu est activé :

1. **Réglages Système → Réseau → Pare-feu** : autoriser les connexions entrantes pour **Praxia**.
2. Le port **8443** (ou celui configuré) doit être accessible depuis le sous-réseau cabinet.
3. Ne **pas** rediriger ce port vers Internet (pas de NAT / port forwarding public).

---

## 5. Tests de connectivité (CLI, debug)

Sur le **client**, avec le token device obtenu à l'appairage :

```bash
# LAN — curl -k uniquement pour debug manuel (l'app utilise le pin SPKI)
curl -k -sS -H "Authorization: Bearer <DEVICE_TOKEN>" \
  "https://<ip-lan>:8443/v1/link/ping"
```

Réponse attendue : `200` avec statut hôte.

---

## 6. Checklist test 2 Mac (LAN v1)

Matériel : **2 Mac** sur le **même WiFi/réseau** (pas de Tailscale requis).

| # | Étape | Attendu |
|---|--------|---------|
| 1 | Hôte : Praxia déverrouillée | Backend + Ollama actifs sur hôte |
| 2 | Hôte : Réglages › Praxia Link › Activer hôte | IP LAN + port 8443 affichés ; code d'appairage visible |
| 3 | Client : onboarding › Connecté au cabinet | Saisie URL `https://<ip>:8443` + code 8 car. |
| 4 | Client : appairage réussi | Pas de spawn Ollama local ; pas de `praxia.db` utilisée |
| 5 | Client : ouvrir liste dossiers | Données = celles de l'hôte |
| 6 | Client : créer / ouvrir un dossier | CRUD via API hôte |
| 7 | Client : **importer un PDF** (onglet Pièces) | Upload `POST /v1/cases/:id/documents/upload` — fichier visible sur hôte |
| 8 | Client : **chat agent** (SSE) | Réponse streamée via HTTPS LAN |
| 9 | Client : verrouillage idle → déverrouillage | Message « Session verrouillée — reconnectez-vous… » ; unlock = Touch ID + ping hôte |
| 10 | Hôte : **révoquer** le poste client | Client bloqué (`401` / UI déconnectée) |
| 11 | Hôte : verrouiller Praxia | Clients perdent l'accès (comportement attendu v1) |
| 12 | (optionnel) Mode strict : approuver client pending | Client passe de « En attente » à actif |

---

## 7. Dépannage

| Symptôme | Piste |
|----------|-------|
| Appairage refusé « licence » / `invalid_proof` | Client et hôte doivent partager le même **`sub`** d'abonnement (sièges distincts OK) |
| Appairage refusé « code invalide » | Code expiré ou mal saisi ; régénérer sur l'hôte |
| Trop de tentatives (`rate_limit_error`) | Attendre 1 min (limite 5 POST/min/IP) |
| Client : erreur réseau / timeout | Hôte verrouillé ou éteint ; mauvaise IP ; pare-feu macOS bloque le port 8443 |
| Mauvaise IP (Wi‑Fi vs Ethernet) | Vérifier l'IP affichée sur l'hôte correspond à l'interface réellement jointe au réseau cabinet ; éditer si besoin avant activation |
| LAN : certificat / pin refusé | Certificat hôte régénéré → **ré-appairer** le client (nouveau pin SPKI) |
| Client révoqué mais encore « connecté » | Normal jusqu'au prochain ping → 401 ; ré-appairer ou dés-appairer localement |
| Import pièce échoue en client | Le client doit uploader via main process (`documents/upload`), pas `import-grants` |
| Hôte verrouillé, clients coupés | Comportement attendu v1 — déverrouiller l'hôte |

---

## 8. Fichiers locaux (référence)

| Fichier | Rôle |
|---------|------|
| `~/Library/Application Support/@praxia/desktop/praxia-link.json` | Rôle host/client/standalone, config LAN, hashes |
| `~/Library/Application Support/@praxia/desktop/link-host-state.json` | État hôte (code, canaux, cert fingerprint) |
| `~/Library/Application Support/@praxia/desktop/link/tls/` | Certificats LAN hôte (mode 600) |
| Tables SQL v18 `link_paired_device`, `link_audit` | Appareils appairés + audit (hôte uniquement) |

---

## Sécurité (résumé)

- Bridge token (`PRAXIA_BRIDGE_TOKEN`) : **localhost uniquement** (`AsyncLocalStorage`).
- Link device token : LAN HTTPS ; hash SHA-256 en DB ; refusé depuis Internet public.
- Pinning certificat SPKI : **LAN uniquement** (cert auto-signé hôte).
- Pas de clé licence en clair sur le réseau : preuve HMAC au pair (`pair-proof` strong/weak).
- Appairage : code 8 car. + rate-limit 5/min/IP + match `sub`.
- Révocation immédiate côté hôte.
- v1 : tout poste appairé = `isAdmin: true` (API cabinet complète) — à scoper v2.
