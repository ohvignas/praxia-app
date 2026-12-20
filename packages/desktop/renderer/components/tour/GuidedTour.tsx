import { useCallback, useEffect, useState } from "react";

/**
 * Visite guidée maison (pas de lib externe) : overlay sombre + découpe
 * spotlight sur l'élément cible (`data-tour-id` posés sur la nav, le bouton
 * « Nouveau dossier », la carte « Importer des PJ » et la barre assistant),
 * tooltip Précédent / Suivant / Passer. Auto-lancée une seule fois après
 * l'onboarding (`praxia.tour.requested` posé par le wizard), relançable depuis
 * le menu Aide (qui repose `requested` et efface `done`).
 *
 * Règle d'écriture : aucun tiret cadratin dans les textes de la visite
 * (virgules, deux-points, points uniquement).
 */

interface TourStep {
  targetId: string;
  title: string;
  body: string;
}

const TOUR_STEPS: readonly TourStep[] = [
  {
    targetId: "dossiers",
    title: "Affaires",
    body: "Vos affaires clients vivent ici : pièces, notes et échéances, chiffrées sur votre Mac.",
  },
  {
    targetId: "nouveau-dossier",
    title: "Créer une affaire",
    body: "Cliquez ici pour ouvrir votre première affaire client : un nom, une référence, c'est tout.",
  },
  {
    targetId: "importer-pieces",
    title: "Ajouter des pièces",
    body: "Glissez vos PDF dans une affaire : tout est chiffré sur votre Mac, et l'assistant peut ensuite les lire.",
  },
  {
    targetId: "bibliotheque",
    title: "Bibliothèque",
    body: "Codes, jurisprudence, conventions collectives : le droit français, en local.",
  },
  {
    targetId: "assistant",
    title: "Parler à l'IA",
    body: "Posez votre question ici : l'assistant cite ses sources et ne répond que depuis vos textes.",
  },
  {
    targetId: "messages",
    title: "Messages",
    body: "Vos échanges email, rattachés à vos affaires.",
  },
  {
    targetId: "reglages",
    title: "Réglages",
    body: "Licence, mises à jour et modèle IA.",
  },
];

const REQUESTED_KEY = "praxia.tour.requested";
const DONE_KEY = "praxia.tour.done";

function readFlag(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function findTarget(targetId: string): Element | null {
  return document.querySelector(`[data-tour-id="${targetId}"]`);
}

/** Premier index avec une cible présente, en partant de `from` dans `dir` ; -1 si aucun. */
function nextVisibleIndex(from: number, dir: 1 | -1): number {
  for (let i = from; i >= 0 && i < TOUR_STEPS.length; i += dir) {
    if (findTarget(TOUR_STEPS[i]!.targetId)) return i;
  }
  return -1;
}

export function GuidedTour() {
  const [active, setActive] = useState(
    () => readFlag(REQUESTED_KEY) === "1" && readFlag(DONE_KEY) !== "1",
  );
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const finish = useCallback(() => {
    try {
      window.localStorage.setItem(DONE_KEY, "1");
      window.localStorage.removeItem(REQUESTED_KEY);
    } catch {
      // localStorage indisponible : on ferme quand même, jamais de crash.
    }
    setActive(false);
  }, []);

  // Mesure la cible de l'étape courante ; cible manquante → saute l'étape
  // (jamais de crash) ; plus aucune cible → clôt la visite proprement.
  useEffect(() => {
    if (!active) return;
    const visible = nextVisibleIndex(index, 1);
    if (visible === -1) {
      finish();
      return;
    }
    if (visible !== index) {
      setIndex(visible);
      return;
    }
    const el = findTarget(TOUR_STEPS[index]!.targetId);
    if (!el) return;
    const update = () => setRect(el.getBoundingClientRect());
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [active, index, finish]);

  if (!active || rect === null) return null;

  const step = TOUR_STEPS[index]!;
  const prevIndex = nextVisibleIndex(index - 1, -1);
  const nextIndex = nextVisibleIndex(index + 1, 1);
  const isLast = nextIndex === -1;

  const goNext = () => {
    if (isLast) finish();
    else {
      setRect(null); // re-ancre proprement : évite un flash à l'ancienne position
      setIndex(nextIndex);
    }
  };
  const goPrev = () => {
    if (prevIndex !== -1) {
      setRect(null); // re-ancre proprement : évite un flash à l'ancienne position
      setIndex(prevIndex);
    }
  };

  // Numérotation calculée sur les seules étapes dont la cible existe vraiment
  // (une cible absente est sautée, elle ne doit pas gonfler le compteur).
  const visibleSteps = TOUR_STEPS.filter((s) => findTarget(s.targetId));
  const visiblePosition = visibleSteps.findIndex((s) => s.targetId === step.targetId) + 1;

  // Tooltip à droite de la cible si la place le permet, sinon en dessous.
  const TOOLTIP_WIDTH = 300;
  const fitsRight = rect.right + 16 + TOOLTIP_WIDTH < window.innerWidth;
  const tooltipStyle: React.CSSProperties = fitsRight
    ? { top: Math.max(12, rect.top), left: rect.right + 16 }
    : {
        top: rect.bottom + 16,
        left: Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - TOOLTIP_WIDTH - 12)),
      };

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Visite guidée">
      {/* Spotlight : découpe par box-shadow géant autour de la cible. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed rounded-lg"
        style={{
          top: rect.top - 6,
          left: rect.left - 6,
          width: rect.width + 12,
          height: rect.height + 12,
          boxShadow: "0 0 0 3px hsl(var(--primary)), 0 0 0 9999px rgb(0 0 0 / 0.72)",
        }}
      />
      <div
        className="fixed w-[300px] rounded-lg border border-border bg-card p-4 shadow-xl"
        style={tooltipStyle}
      >
        <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
          Étape {visiblePosition} sur {visibleSteps.length}
        </p>
        <h2 className="mt-1 text-[14px] font-semibold text-foreground">{step.title}</h2>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{step.body}</p>
        <div className="mt-3 flex items-center justify-between">
          <button
            type="button"
            onClick={finish}
            className="rounded-md px-2 py-1.5 text-[12px] text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            Passer
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={goPrev}
              disabled={prevIndex === -1}
              className="rounded-md border border-border px-2.5 py-1.5 text-[12px] text-foreground hover:bg-muted disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              Précédent
            </button>
            <button
              type="button"
              onClick={goNext}
              className="rounded-md bg-primary px-2.5 py-1.5 text-[12px] font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              {isLast ? "Terminer" : "Suivant"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
