# @praxia/server

Wrapper Docker pour le **Mode Server** de Praxia (multi-user, API HTTP OpenAI-compat, déploiement cabinet).

À implémenter dans les Plans 27 à 35. Pour l'instant, ce package est un squelette.

## Stack
- Express (hérité shared) + auth multi-user (Plan 29)
- Docker + reverse proxy Nginx (Plan 34)
- 2FA TOTP + SSO SAML/OIDC (Plan 30)
- API HTTP `/api/v1/chat/completions` compatible OpenAI (Plan 27)

## Voir aussi
- Design doc §4.2 — Mode Server
- Design doc §4.2.1 — Variante LAN-only PC dédié cabinet
- Design doc §17 — API HTTP compatible OpenAI
