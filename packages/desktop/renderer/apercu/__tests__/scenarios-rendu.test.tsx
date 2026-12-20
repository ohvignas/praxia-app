// Chaque scénario de l'aperçu rend l'écran attendu (vrai <App/>, vrai parcours d'accueil), sans erreur de console,
// sans appel de pont ni route HTTP non simulés, sans appel réseau sortant.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";
import { App } from "../../App";
import { demarrerApercu } from "../simulateur";

// `attendus` : nombre d'états propres au scénario (cf. `etatsAttendus`) que __apercuControle() doit trouver à l'écran.
const CAS: Array<{ url: string; etape: string | null; texte?: RegExp; attendus?: number }> = [
  { url: "?apercu=1&scenario=premiere-installation", etape: "welcome" },
  { url: "?apercu=1&scenario=base-existante", etape: null, texte: /Tableau de bord/ },
  { url: "?apercu=1&scenario=espace-insuffisant&etape=stockage", etape: "storage", texte: /espace|Espace/, attendus: 1 },
  { url: "?apercu=1&scenario=tout-en-ligne&etape=modele", etape: "model", attendus: 1 },
  { url: "?apercu=1&scenario=modele-local&etape=modele", etape: "model" },
  // Bibliothèque injoignable : le message d'indisponibilité se voit sans rien déplier.
  { url: "?apercu=1&scenario=bibliotheque-en-panne&etape=bibliotheque", etape: "pack", texte: /Liste indisponible hors ligne/, attendus: 3 },
  // Mode essai : le message d'essai à l'écran et le bouton de dossier désactivé (jamais d'icône de chargement).
  { url: "?apercu=1&scenario=mode-essai&etape=stockage", etape: "storage", texte: /Mode essai/, attendus: 2 },
  // Le pilote choisit le dossier : l'alerte iCloud doit vraiment s'afficher.
  { url: "?apercu=1&scenario=premiere-installation&etape=stockage&alerte=cloud-sync", etape: "storage", texte: /iCloud/, attendus: 1 },
  // `&prod=1` : parcours de production, sans « Passer » ; le pilote se connecte au compte fictif.
  { url: "?apercu=1&scenario=payant-en-ligne&etape=bibliotheque&prod=1", etape: "pack", attendus: 2 },
  // Modèle sur ce Mac : la bibliothèque attend le démarrage du téléchargement, puis le pilote avance.
  { url: "?apercu=1&scenario=modele-local&etape=phrase&prod=1", etape: "recovery" },
  // Téléchargement du modèle en échec : une phrase lisible à l'écran (jamais le détail technique), « Suivant » bloqué.
  { url: "?apercu=1&scenario=modele-local&etape=bibliotheque&prod=1&echec=modele", etape: "pack", texte: /Le téléchargement du modèle n'a pas abouti/ },
  // Compte payant sans réseau, comme en production : « Réessayer » seulement, jamais « Continuer sans bibliothèque ».
  { url: "?apercu=1&scenario=payant-hors-ligne&etape=bibliotheque&prod=1", etape: "pack", attendus: 3 },
  // Compte gratuit (développement : l'étape Compte se passe) : avantages de l'abonnement et « Continuer sans bibliothèque ».
  { url: "?apercu=1&scenario=gratuit&etape=bibliotheque", etape: "pack", texte: /Avec l'abonnement Praxia/, attendus: 2 },
  // Compte gratuit sans licence, comme en production : l'étape Compte bloque, avec la réponse réelle du faux pont.
  { url: "?apercu=1&scenario=gratuit&etape=bibliotheque&prod=1", etape: "account", texte: /Aucune licence n'est associée à ce compte/ },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as { praxia?: unknown }).praxia;
  delete window.__apercu;
  // `&prod=1` d'un cas précédent ne doit pas valoir pour le suivant (raccourcis de développement masqués).
  delete document.documentElement.dataset.apercuProd;
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("scénarios de l'aperçu rendus dans la vraie app", () => {
  for (const cas of CAS) {
    it(cas.url, async () => {
      const erreurs: string[] = [];
      vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void erreurs.push(a.map(String).join(" ")));
      vi.spyOn(console, "info").mockImplementation(() => {});
      window.history.replaceState(null, "", `/${cas.url}`);
      const global = demarrerApercu({ latence: 0, dureeTelechargement: 0, panneau: false });
      const { container } = render(<App />);

      await waitFor(
        () => {
          const etape = container.querySelector("[data-step]")?.getAttribute("data-step") ?? null;
          expect(etape).toBe(cas.etape);
          if (cas.texte) expect(container.textContent ?? "").toMatch(cas.texte);
          if (cas.attendus) {
            const r = window.__apercuControle!();
            expect(r.etatsAttendus).toHaveLength(cas.attendus);
            expect(r.etatsAttendus.filter((e) => !e.present)).toEqual([]);
          }
        },
        { timeout: 20_000, interval: 50 },
      );

      // Rendu « comme en production » : aucun raccourci de développement dans la page.
      if (cas.url.includes("prod=1")) {
        expect(container.querySelector('[data-testid="onboarding-skip"], [data-testid="onboarding-later"]')).toBeNull();
      }
      expect(erreurs).toEqual([]);
      expect(global.journal.pont.appels).toEqual([]);
      expect(global.journal.http.nonSimules).toEqual([]);
      expect(global.journal.http.sortantsBloques).toEqual([]);
    }, 30_000);
  }
});
