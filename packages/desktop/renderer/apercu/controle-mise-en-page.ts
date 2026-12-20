// Contrôle de mise en page rejouable : `window.__apercuControle()` (exposé en mode aperçu) renvoie, pour l'écran
// courant et la taille de fenêtre courante, un objet JSON. À appeler à 1024×700 (taille minimale de la fenêtre) et
// 1440×900 avant toute poussée d'interface. Aucun outil externe : n'importe quel navigateur piloté peut l'évaluer.

export interface ElementSignale {
  /** Description courte : balise, data-testid, id, classes, début du texte. */
  element: string;
  rect: { x: number; y: number; w: number; h: number };
  detail?: string;
}

export interface ResultatControle {
  taille: { largeur: number; hauteur: number };
  etape: string | null;
  route: string;
  /** `documentElement.scrollHeight > innerHeight` */
  pageDefile: boolean;
  /** `onboarding-wizard.scrollHeight > clientHeight` ; null hors accueil. */
  accueilDepasse: boolean | null;
  /** Pied de l'accueil entièrement dans la fenêtre ; null s'il n'y en a pas (étape à navigation propre, ou hors accueil). */
  piedVisible: boolean | null;
  horsFenetre: ElementSignale[];
  textesTronques: ElementSignale[];
  petitesCibles: ElementSignale[];
  /** Écrans d'accueil seulement : conteneurs visibles en `overflow` auto/scroll dont le contenu défile (`scrollHeight > clientHeight + 1`). */
  defilementInterne: ElementSignale[];
  /** Zones qui défilent par choix (`data-apercu-defilement="<nom>"`) : listées, jamais en échec. */
  defilementAutorise: string[];
  /** Cartes de modèle (`[data-model-card]`) visibles de hauteurs différentes de plus de 1 px. */
  cartesInegales: ElementSignale[];
  /** États propres au scénario (alerte, modèle en ligne, bibliothèque injoignable…) : chacun doit être à l'écran. */
  etatsAttendus: { nom: string; present: boolean }[];
  ok: boolean;
}

/** État que l'écran doit montrer : un sélecteur présent et visible, et/ou un texte dans l'écran courant. */
export interface EtatAttendu {
  nom: string;
  selecteur?: string;
  texte?: RegExp;
}

function etatPresent(doc: Document, vue: Window, a: EtatAttendu): boolean {
  const racine = doc.querySelector('[data-step]') ?? doc.body;
  if (a.selecteur) {
    const el = racine.querySelector(a.selecteur) ?? doc.querySelector(a.selecteur);
    if (!el) return false;
    const st = vue.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden') return false;
    if (a.texte && !a.texte.test(el.textContent ?? '')) return false;
    return true;
  }
  return a.texte ? a.texte.test(racine.textContent ?? '') : false;
}

const MAX = 30;
const CIBLE_MIN = 24;

function decrire(el: Element): string {
  const parts = [el.tagName.toLowerCase()];
  const testid = el.getAttribute("data-testid");
  if (testid) parts.push(`[data-testid=${testid}]`);
  if (el.id) parts.push(`#${el.id}`);
  const texte = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (texte) parts.push(`« ${texte} »`);
  return parts.join(" ");
}

const rectDe = (r: DOMRect) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });

function exclu(el: Element): boolean {
  return el.closest("[data-apercu-panneau]") !== null;
}

function visible(el: Element, vue: Window): boolean {
  const st = vue.getComputedStyle(el);
  if (st.display === "none" || st.visibility === "hidden" || (st.opacity !== "" && Number(st.opacity) === 0)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/** Partie de l'élément réellement visible après découpe par ses ancêtres à débordement non visible. */
function partieVisible(el: Element, vue: Window): DOMRect | null {
  const r = el.getBoundingClientRect();
  let x1 = r.left;
  let y1 = r.top;
  let x2 = r.right;
  let y2 = r.bottom;
  // Valeur vide (moteurs sans mise en page, ex. jsdom) = « visible ».
  const coupe = (v: string) => v !== "" && v !== "visible";
  for (let a = el.parentElement; a && a !== vue.document.documentElement; a = a.parentElement) {
    const st = vue.getComputedStyle(a);
    if (coupe(st.overflowX) || coupe(st.overflowY)) {
      const ar = a.getBoundingClientRect();
      if (coupe(st.overflowX)) {
        x1 = Math.max(x1, ar.left);
        x2 = Math.min(x2, ar.right);
      }
      if (coupe(st.overflowY)) {
        y1 = Math.max(y1, ar.top);
        y2 = Math.min(y2, ar.bottom);
      }
      if (x2 <= x1 || y2 <= y1) return null;
    }
  }
  return new DOMRect(x1, y1, x2 - x1, y2 - y1);
}

const CLIQUABLES =
  'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="checkbox"], [role="radio"], [role="tab"], [role="switch"], [role="menuitem"]';

export function controlerMiseEnPage(vue: Window = window, attendus: EtatAttendu[] = []): ResultatControle {
  const doc = vue.document;
  const largeur = vue.innerWidth;
  const hauteur = vue.innerHeight;
  const tous = Array.from(doc.body.querySelectorAll("*")).filter((el) => !exclu(el) && !(el instanceof SVGElement && el.ownerSVGElement));

  const horsFenetre: ElementSignale[] = [];
  const textesTronques: ElementSignale[] = [];
  const defilementInterne: ElementSignale[] = [];
  const defilementAutorise: string[] = [];
  // Règle stricte « rien ne défile » : écrans d'accueil seulement. Ailleurs (Réglages…), le défilement interne est légitime.
  const ecranAccueil = doc.querySelector('[data-testid="onboarding-wizard"]') !== null;
  for (const el of tous) {
    if (!visible(el, vue)) continue;
    const he0 = el as HTMLElement;
    if (ecranAccueil && defilementInterne.length < MAX && he0.clientHeight > 0 && he0.scrollHeight > he0.clientHeight + 1) {
      const st0 = vue.getComputedStyle(el);
      const oy = st0.overflowY || st0.overflow;
      // Exception nommée (visionneuse de la charte, volet des bases) : défilement voulu, listé à part.
      const nom = he0.dataset.apercuDefilement;
      if ((oy === "auto" || oy === "scroll") && nom) {
        if (!defilementAutorise.includes(nom)) defilementAutorise.push(nom);
      } else if (oy === "auto" || oy === "scroll") {
        defilementInterne.push({
          element: decrire(el),
          rect: rectDe(el.getBoundingClientRect()),
          detail: `${he0.scrollHeight}px de contenu pour ${he0.clientHeight}px`,
        });
      }
    }
    const vis = partieVisible(el, vue);
    if (!vis) continue;
    // Entièrement hors de la fenêtre ET focalisable (lien d'évitement « Aller au contenu », révélé au focus) : voulu.
    const entierementHors = vis.right <= 0 || vis.bottom <= 0 || vis.left >= largeur || vis.top >= hauteur;
    const revelableAuFocus = entierementHors && el.matches("a[href], button");
    if (!revelableAuFocus && horsFenetre.length < MAX && (vis.left < -1 || vis.top < -1 || vis.right > largeur + 1 || vis.bottom > hauteur + 1)) {
      // Ne signaler que l'élément le plus haut qui déborde (pas tous ses descendants).
      const parent = el.parentElement;
      const pr = parent ? partieVisible(parent, vue) : null;
      const parentDeborde = pr && (pr.left < -1 || pr.top < -1 || pr.right > largeur + 1 || pr.bottom > hauteur + 1);
      if (!parentDeborde) horsFenetre.push({ element: decrire(el), rect: rectDe(vis) });
    }
    const st = vue.getComputedStyle(el);
    const he = el as HTMLElement;
    if (textesTronques.length < MAX && he.clientWidth > 0 && he.scrollWidth > he.clientWidth + 1 && (el.textContent ?? "").trim() !== "") {
      const ox = st.overflowX || st.overflow; // raccourci non développé par certains moteurs
      if (ox === "hidden" || ox === "clip" || st.textOverflow === "ellipsis") {
        textesTronques.push({ element: decrire(el), rect: rectDe(el.getBoundingClientRect()), detail: `${he.scrollWidth}px de texte pour ${he.clientWidth}px` });
      } else if (ox === "auto" || ox === "scroll") {
        textesTronques.push({ element: decrire(el), rect: rectDe(el.getBoundingClientRect()), detail: `défilement horizontal (${he.scrollWidth} > ${he.clientWidth})` });
      }
    }
  }

  const petitesCibles: ElementSignale[] = [];
  for (const el of Array.from(doc.querySelectorAll(CLIQUABLES))) {
    if (exclu(el) || !visible(el, vue) || (el as HTMLButtonElement).disabled) continue;
    if (!partieVisible(el, vue)) continue;
    const r = el.getBoundingClientRect();
    if (r.width >= CIBLE_MIN && r.height >= CIBLE_MIN) continue;
    // Case à cocher dans une étiquette cliquable assez grande : la cible est l'étiquette (WCAG 2.5.8).
    const etiquette = el.closest("label") ?? (el.id ? doc.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null);
    if (etiquette) {
      const lr = etiquette.getBoundingClientRect();
      if (lr.width >= CIBLE_MIN && lr.height >= CIBLE_MIN) continue;
    }
    // Lien dans une phrase : exempté (WCAG 2.5.8, cible en ligne).
    if (el.tagName === "A" && vue.getComputedStyle(el).display === "inline") continue;
    if (petitesCibles.length < MAX) petitesCibles.push({ element: decrire(el), rect: rectDe(r), detail: `${Math.round(r.width)}×${Math.round(r.height)} px` });
  }

  // Cartes d'une même grille : même hauteur (modèles ; fournisseurs en ligne, par groupe « disponible » / « bientôt »).
  const groupes = new Map<string, HTMLElement[]>();
  for (const el of Array.from(doc.querySelectorAll<HTMLElement>("[data-model-card], [data-provider-card]"))) {
    if (!visible(el, vue)) continue;
    const cle = el.hasAttribute("data-model-card") ? "modele" : `fournisseur:${el.getAttribute("data-provider-card") ?? ""}`;
    groupes.set(cle, [...(groupes.get(cle) ?? []), el]);
  }
  const cartesInegales: ElementSignale[] = [];
  for (const cartes of groupes.values()) {
    const hauteurs = cartes.map((el) => el.getBoundingClientRect().height);
    const min = Math.min(...hauteurs);
    const max = Math.max(...hauteurs);
    if (cartes.length < 2 || max - min <= 1) continue;
    const basse = cartes[hauteurs.indexOf(min)]!;
    cartesInegales.push({
      element: decrire(basse),
      rect: rectDe(basse.getBoundingClientRect()),
      detail: `hauteurs ${Math.round(min)} à ${Math.round(max)} px`,
    });
  }

  const assistant = doc.querySelector<HTMLElement>('[data-testid="onboarding-wizard"]');
  const pied = doc.querySelector<HTMLElement>('[data-testid="onboarding-footer"]');
  const pr = pied?.getBoundingClientRect();
  const pageDefile = doc.documentElement.scrollHeight > vue.innerHeight;
  const accueilDepasse = assistant ? assistant.scrollHeight > assistant.clientHeight : null;
  const piedVisible = pr ? pr.top >= 0 && pr.left >= 0 && pr.bottom <= hauteur + 0.5 && pr.right <= largeur + 0.5 : null;

  return {
    taille: { largeur, hauteur },
    etape: doc.querySelector("[data-step]")?.getAttribute("data-step") ?? null,
    route: vue.location.hash || "#/",
    pageDefile,
    accueilDepasse,
    piedVisible,
    horsFenetre,
    textesTronques,
    petitesCibles,
    defilementInterne,
    defilementAutorise,
    cartesInegales,
    etatsAttendus: attendus.map((a) => ({ nom: a.nom, present: etatPresent(doc, vue, a) })),
    ok:
      attendus.every((a) => etatPresent(doc, vue, a)) &&
      !pageDefile &&
      accueilDepasse !== true &&
      piedVisible !== false &&
      horsFenetre.length === 0 &&
      textesTronques.length === 0 &&
      petitesCibles.length === 0 &&
      defilementInterne.length === 0 &&
      cartesInegales.length === 0,
  };
}
