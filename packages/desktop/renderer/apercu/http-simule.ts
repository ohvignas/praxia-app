// Faux serveur local du mode aperçu : `fetch` est intercepté.
//   - adresse du serveur simulé (BASE_URL_APERCU, donnée par le faux `getBridgeConfig`) → réponses fictives ;
//   - même origine (fichiers servis par Vite, HMR) → inchangé ;
//   - TOUT autre hôte → refusé (aucun appel réseau sortant : ni service juridique, ni fournisseur de modèle, ni portail).
// Une route non simulée répond 501 avec un message lisible et journalise l'appel (jamais un blocage silencieux).

import { acceptCustomModel, type OnlineProviderId } from "@praxia/model-selector/public";
import { BASE_URL_APERCU } from "./pont-simule";
import {
  SOMMAIRE_BIBLIOTHEQUE,
  STATS_BIBLIOTHEQUE,
  STATUT_BIBLIOTHEQUE,
  creerDonnees,
  dansJours,
  statutIngestion,
  type DonneesApercu,
} from "./donnees-fictives";

type Reponse = { status?: number; body: unknown };
type Gestionnaire = (m: RegExpMatchArray, corps: unknown, url: URL, d: DonneesApercu) => unknown; // une `Reponse` ({status, body}) ou directement le corps (200)

const ok = (body: unknown): Reponse => ({ status: 200, body });
const introuvable = (quoi: string): Reponse => ({ status: 404, body: { error: { message: `${quoi} introuvable (aperçu).` } } });

function routes(): Array<[string, RegExp, Gestionnaire]> {
  return [
    ["GET", /^\/v1\/cases$/, (_m, _c, _u, d) => ({ data: d.affaires, next_cursor: null })],
    [
      "POST",
      /^\/v1\/cases$/,
      (_m, c, _u, d) => {
        const entree = (c ?? {}) as { reference?: string; client_name?: string; matter?: string };
        const nouvelle = {
          id: `aff-${Date.now()}`,
          reference: entree.reference ?? "APERCU-NEW",
          client_name: entree.client_name ?? "Client fictif",
          matter: entree.matter ?? "",
          sensitivity: "medium" as const,
          jurisdiction_id: "FR",
          created_at: new Date().toISOString(),
          pieces_count: 0,
          workflow_status: "intake" as const,
        };
        d.affaires.unshift(nouvelle);
        return nouvelle;
      },
    ],
    ["GET", /^\/v1\/cases\/([^/]+)$/, (m, _c, _u, d) => d.affaires.find((a) => a.id === m[1]) ?? introuvable("Affaire")],
    [
      "PATCH",
      /^\/v1\/cases\/([^/]+)$/,
      (m, c, _u, d) => {
        const a = d.affaires.find((x) => x.id === m[1]);
        if (!a) return introuvable("Affaire");
        Object.assign(a, c);
        return a;
      },
    ],
    ["GET", /^\/v1\/cases\/([^/]+)\/documents$/, (m, _c, _u, d) => ({ data: d.documents[m[1]!] ?? [] })],
    ["GET", /^\/v1\/cases\/([^/]+)\/ingestion-status$/, (m, _c, _u, d) => statutIngestion(d.documents[m[1]!] ?? [])],
    ["GET", /^\/v1\/cases\/([^/]+)\/generations$/, () => ({ data: [] })],
    ["GET", /^\/v1\/cases\/([^/]+)\/deadlines$/, (m, _c, _u, d) => ({ data: d.echeances.filter((e) => e.case_id === m[1]) })],
    ["GET", /^\/v1\/cases\/([^/]+)\/tasks$/, (m, _c, _u, d) => ({ data: d.taches.filter((t) => t.case_id === m[1]) })],
    ["GET", /^\/v1\/cases\/([^/]+)\/notes$/, (m, _c, _u, d) => ({ data: d.notes.filter((n) => n.case_id === m[1]) })],
    ["GET", /^\/v1\/cases\/([^/]+)\/time-entries$/, () => ({ data: [] })],
    ["GET", /^\/v1\/cases\/([^/]+)\/fee-agreement$/, () => ({ data: null })],
    ["GET", /^\/v1\/deadlines$/, (_m, _c, _u, d) => ({ data: d.echeances.filter((e) => !e.done_at) })],
    ["GET", /^\/v1\/deadlines\/overdue$/, (_m, _c, _u, d) => ({ data: d.echeances.filter((e) => e.due_date < dansJours(0).slice(0, 10)) })],
    ["GET", /^\/v1\/clients$/, (_m, _c, _u, d) => ({ data: d.clients })],
    [
      "GET",
      /^\/v1\/clients\/([^/]+)$/,
      (m, _c, _u, d) => {
        const client = d.clients.find((c) => c.id === m[1]);
        if (!client) return introuvable("Client");
        const affaires = d.affaires
          .filter((a) => a.client_id === client.id)
          .map((a) => ({ id: a.id, reference: a.reference, matter: a.matter, workflow_status: a.workflow_status ?? "active", created_at: a.created_at }));
        return { client, affaires };
      },
    ],
    ["GET", /^\/v1\/conflicts\/check$/, () => ({ data: [] })],
    ["GET", /^\/v1\/score$/, () => ({ score: 82, computed_at: new Date().toISOString(), period: "week", breakdown: { deadlines: 90, pieces: 75, conformity: 80 } })],
    ["GET", /^\/v1\/notifications$/, (_m, _c, _u, d) => ({ data: d.notifications, unread: d.notifications.filter((n) => !n.read_at).length })],
    ["POST", /^\/v1\/notifications\/read-all$/, (_m, _c, _u, d) => {
      d.notifications.forEach((n) => (n.read_at ??= new Date().toISOString()));
      return { read: d.notifications.length };
    }],
    ["POST", /^\/v1\/notifications\/([^/]+)\/read$/, () => ({ read: true })],
    ["GET", /^\/v1\/profile$/, (_m, _c, _u, d) => d.profil],
    ["PUT", /^\/v1\/profile$/, (_m, c, _u, d) => Object.assign(d.profil, c, { updated_at: new Date().toISOString() })],
    ["GET", /^\/v1\/cabinet$/, (_m, _c, _u, d) => d.cabinet],
    ["PATCH", /^\/v1\/cabinet$/, (_m, c, _u, d) => Object.assign(d.cabinet, c)],
    ["GET", /^\/v1\/members$/, (_m, _c, _u, d) => ({ data: d.membres })],
    ["GET", /^\/v1\/models$/, () => ({ object: "list", data: [{ id: "modele-local-apercu", object: "model", created: 0, owned_by: "apercu" }] })],
    ["GET", /^\/v1\/settings\/ai-model$/, (_m, _c, _u, d) => d.modeles],
    // Modèle personnalisé (Réglages › Modèle en ligne) : même règle que le serveur (acceptCustomModel), sans appel sortant.
    ["POST", /^\/v1\/settings\/ai-model\/models$/, (_m, c) => {
      const { providerId, customModelId } = (c ?? {}) as { providerId?: OnlineProviderId; customModelId?: unknown };
      if (!providerId || typeof customModelId !== "string") return { status: 400, body: { error: { message: "Réglage invalide." } } };
      const r = acceptCustomModel(providerId, customModelId);
      if (!r.ok) return { ok: false, reason: r.reason, message: r.message };
      return { ok: true, models: [{ id: r.model.id, label: r.model.id, contextTokens: null, priceTier: null, origin: "unverified" }] };
    }],
    ["GET", /^\/v1\/settings\/web-search$/, () => ({ provider: "duckduckgo", hasPerplexityKey: false })],
    ["GET", /^\/v1\/templates$/, (_m, _c, _u, d) => ({ data: d.gabarits })],
    ["GET", /^\/v1\/agent\/threads$/, () => ({ data: [] })],
    ["GET", /^\/v1\/agent-defs$/, () => ({ data: [] })],
    ["GET", /^\/v1\/mail\/accounts$/, () => ({ data: [] })],
    ["GET", /^\/v1\/mail\/contacts$/, () => ({ data: [] })],
    ["GET", /^\/v1\/mail\/(cases|clients)\/([^/]+)\/threads$/, () => ({ data: [] })],
    ["GET", /^\/v1\/mail\/oauth\/(google|microsoft)\/configured$/, () => ({ configured: false })],
    ["GET", /^\/v1\/link\/host\/(devices|channels)$/, () => ({ data: [] })],
    ["GET", /^\/v1\/link\/host\/audit$/, () => ({ data: [] })],
    ["GET", /^\/v1\/search\/pieces$/, () => ({ data: [] })],
    ["GET", /^\/v1\/legal-library\/status$/, () => STATUT_BIBLIOTHEQUE],
    ["GET", /^\/v1\/legal-library\/([^/]+)\/stats$/, () => ({ data: STATS_BIBLIOTHEQUE })],
    ["GET", /^\/v1\/legal-library\/([^/]+)\/capabilities$/, () => ({ data: { citingDecisions: false } })],
    ["GET", /^\/v1\/legal-library\/([^/]+)\/toc$/, () => ({ data: SOMMAIRE_BIBLIOTHEQUE })],
    [
      "GET",
      /^\/v1\/legal-library\/([^/]+)\/toc\/roots$/,
      () => ({ data: SOMMAIRE_BIBLIOTHEQUE.filter((e) => e.depth === 0).map((e) => ({ ...e, has_children: true })) }),
    ],
    ["GET", /^\/v1\/legal-library\/([^/]+)\/search$/, () => ({ data: [], notice: "Aperçu : la recherche juridique n'interroge aucun serveur." })],
  ];
}

export interface JournalHttp {
  nonSimules: string[];
  sortantsBloques: string[];
}

function repondre(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** Traite une requête vers le serveur simulé (exportée pour les tests). */
export function traiterRequete(methode: string, url: URL, corps: unknown, d: DonneesApercu, journal: JournalHttp): Response {
  for (const [m, motif, gestionnaire] of routes()) {
    if (m !== methode) continue;
    const correspondance = url.pathname.match(motif);
    if (!correspondance) continue;
    const r = gestionnaire(correspondance, corps, url, d);
    if (r && typeof r === "object" && "body" in r && "status" in r) return repondre((r as Reponse).status ?? 200, (r as Reponse).body);
    return repondre(200, r);
  }
  const quoi = `${methode} ${url.pathname}`;
  journal.nonSimules.push(quoi);
  console.warn(`[aperçu] HTTP non simulé : ${quoi} → 501 (ajoutez la route à renderer/apercu/http-simule.ts)`);
  return repondre(501, { error: { message: `Aperçu : réponse non simulée pour ${quoi}.` } });
}

/** Remplace `window.fetch`. Renvoie le journal des appels non simulés et des sorties bloquées. */
export function installerHttpSimule(cible: Window = window, donnees: DonneesApercu = creerDonnees()): JournalHttp {
  const journal: JournalHttp = { nonSimules: [], sortantsBloques: [] };
  const fetchOriginal = cible.fetch.bind(cible);
  const base = new URL(BASE_URL_APERCU);
  cible.fetch = async (entree: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const brut = typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url;
    const url = new URL(brut, cible.location.href);
    const methode = (init?.method ?? (entree instanceof Request ? entree.method : "GET")).toUpperCase();
    if (url.origin === base.origin) {
      let corps: unknown = undefined;
      if (typeof init?.body === "string") {
        try {
          corps = JSON.parse(init.body);
        } catch {
          corps = init.body;
        }
      }
      await new Promise((r) => setTimeout(r, 60));
      return traiterRequete(methode, url, corps, donnees, journal);
    }
    if (url.origin === cible.location.origin) return fetchOriginal(entree, init);
    journal.sortantsBloques.push(`${methode} ${url.origin}${url.pathname}`);
    console.error(`[aperçu] appel réseau sortant BLOQUÉ : ${methode} ${url.origin}${url.pathname}`);
    throw new TypeError(`Aperçu : appel réseau sortant bloqué (${url.host}).`);
  };
  return journal;
}
