import * as React from "react";
import { Download, Loader2, PenLine, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import {
  CHARTER_DATE,
  CHARTER_SECTIONS,
  CHARTER_VERSION,
  charterAcceptance,
  formatCharterDate,
  formatCharterDay,
  type CharterAcceptance,
} from "../charter-content";

/** Sections par page de la visionneuse : des feuilles courtes, lisibles sans perdre le fil. */
const SECTIONS_PER_PAGE = 3;
/** Marge (px) sous laquelle le bas du document est considéré comme atteint. */
const END_TOLERANCE_PX = 8;

const PAGES: ReadonlyArray<ReadonlyArray<{ title: string; body: string }>> = Array.from(
  { length: Math.ceil(CHARTER_SECTIONS.length / SECTIONS_PER_PAGE) },
  (_, i) => CHARTER_SECTIONS.slice(i * SECTIONS_PER_PAGE, (i + 1) * SECTIONS_PER_PAGE),
);

const CHARTER_DATE_FR = CHARTER_DATE.split("-").reverse().join("/");

export interface CharterCopyResult {
  saved: boolean;
  path?: string;
  reason?: "not_accepted";
}

/**
 * Étape Charte, présentée comme un document : les feuilles défilent dans la seule zone qui défile
 * (`data-apercu-defilement="charte"`) et la dernière se termine par un cartouche « Lu et approuvé » où l'on saisit
 * son nom puis approuve d'un clic. L'acceptation est horodatée et enregistrée sur ce Mac par le processus principal.
 */
export function CharterStep({
  acceptance,
  onAccept,
  onCancel,
  onSaveCopy,
  now = () => new Date(),
}: {
  acceptance: CharterAcceptance | null;
  onAccept: (acceptance: CharterAcceptance) => void | Promise<void>;
  onCancel: () => void;
  onSaveCopy?: (() => Promise<CharterCopyResult>) | undefined;
  now?: () => Date;
}) {
  const viewerRef = React.useRef<HTMLDivElement>(null);
  const cartoucheRef = React.useRef<HTMLDivElement>(null);
  const nameRef = React.useRef<HTMLInputElement>(null);
  const [readToEnd, setReadToEnd] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [name, setName] = React.useState("");
  const [accepting, setAccepting] = React.useState(false);
  const [acceptError, setAcceptError] = React.useState(false);
  const [copy, setCopy] = React.useState<{ state: "idle" | "busy" | "error" } | { state: "saved"; file: string }>({
    state: "idle",
  });

  const onScroll = React.useCallback(() => {
    const el = viewerRef.current;
    // clientHeight nul : pas de mise en page (rendu hors écran), rien n'est considéré comme lu.
    if (!el || el.clientHeight === 0) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - END_TOLERANCE_PX) setReadToEnd(true);
    // Page courante : la dernière feuille dont le haut a passé le milieu de la zone visible.
    const top = el.getBoundingClientRect().top;
    const sheets = Array.from(el.querySelectorAll<HTMLElement>("[data-charter-page]"));
    let current = 1;
    sheets.forEach((sheet, i) => {
      if (sheet.getBoundingClientRect().top - top <= el.clientHeight / 2) current = i + 1;
    });
    setPage(current);
  }, []);

  // Écran assez haut pour tout afficher : le bas est atteint sans défiler.
  React.useEffect(() => {
    onScroll();
  }, [onScroll]);

  const trimmedName = name.trim();
  const canAccept = readToEnd && trimmedName.length > 0 && !accepting;

  async function accept() {
    if (!canAccept) return;
    setAccepting(true);
    setAcceptError(false);
    try {
      await onAccept(await charterAcceptance({ name: trimmedName, now: now() }));
    } catch {
      setAcceptError(true);
    } finally {
      setAccepting(false);
    }
  }

  async function saveCopy() {
    if (!onSaveCopy) return;
    setCopy({ state: "busy" });
    try {
      const result = await onSaveCopy();
      setCopy(result.saved ? { state: "saved", file: result.path?.split("/").pop() ?? "" } : { state: "idle" });
    } catch {
      setCopy({ state: "error" });
    }
  }

  function goToCartouche() {
    // Le cartouche clôt le document : l'amener en haut fait buter le défilement en bas de la dernière feuille.
    cartoucheRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (!acceptance) nameRef.current?.focus({ preventScroll: true });
  }

  const approveHint = !readToEnd
    ? "Lisez la charte jusqu'au bout pour approuver."
    : trimmedName.length === 0
      ? "Saisissez votre nom pour approuver."
      : "Cliquez ici pour apposer la mention « Lu et approuvé ».";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div
        ref={viewerRef}
        onScroll={onScroll}
        tabIndex={0}
        role="document"
        aria-label="Charte d'usage et conditions, document complet"
        data-testid="charter-viewer"
        data-apercu-defilement="charte"
        className="min-h-0 flex-1 space-y-4 overflow-y-auto rounded-lg border bg-muted/40 p-4 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        {PAGES.map((sections, index) => {
          const last = index === PAGES.length - 1;
          return (
            <article
              key={index}
              data-charter-page={index + 1}
              className="mx-auto max-w-2xl space-y-4 rounded-md border bg-card p-6 text-sm text-card-foreground shadow-sm"
            >
              <header className="flex items-baseline justify-between gap-4 border-b pb-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Charte d&apos;usage et conditions de Praxia</span>
                <span>
                  Version {CHARTER_VERSION} du {CHARTER_DATE_FR}
                </span>
              </header>
              {sections.map((section) => (
                <section key={section.title} className="space-y-1">
                  <h2 className="font-medium text-foreground">{section.title}</h2>
                  <p className="leading-relaxed text-muted-foreground">{section.body}</p>
                </section>
              ))}

              {last ? (
                <div
                  ref={cartoucheRef}
                  data-testid="charter-cartouche"
                  className="mt-6 space-y-3 rounded-sm border border-foreground/60 p-4"
                >
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Lu et approuvé</p>
                  {acceptance ? (
                    <div data-testid="charter-signature" className="space-y-3">
                      <p className="border-b border-dashed pb-2 text-lg italic leading-snug text-foreground">
                        Lu et approuvé — {acceptance.name} —{" "}
                        <span className="whitespace-nowrap">{formatCharterDate(acceptance.acceptedAt)}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Acceptation horodatée, enregistrée sur ce Mac · version {acceptance.version}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {onSaveCopy ? (
                          <Button variant="outline" size="sm" onClick={() => void saveCopy()} disabled={copy.state === "busy"}>
                            {copy.state === "busy" ? (
                              <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                            ) : (
                              <Download className="size-4" strokeWidth={1.5} />
                            )}
                            Enregistrer une copie (PDF)
                          </Button>
                        ) : null}
                        <Button variant="ghost" size="sm" onClick={onCancel}>
                          Annuler
                        </Button>
                      </div>
                      {copy.state === "saved" ? (
                        <p className="text-xs text-muted-foreground" role="status">
                          Copie enregistrée : {copy.file}
                        </p>
                      ) : copy.state === "error" ? (
                        <p className="flex items-center gap-2 text-xs text-destructive" role="alert">
                          <TriangleAlert className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                          La copie n&apos;a pas pu être enregistrée. Réessayez.
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-2">
                        <label htmlFor="charter-name" className="text-xs text-muted-foreground">
                          Nom et prénom
                        </label>
                        <input
                          ref={nameRef}
                          id="charter-name"
                          autoComplete="name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void accept();
                          }}
                          className="h-8 w-full border-0 border-b border-input bg-transparent px-1 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none"
                        />
                        <span className="text-xs text-muted-foreground">Date</span>
                        <span className="border-b border-input px-1 pb-1 text-sm text-foreground">
                          {formatCharterDay(now().toISOString())}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={!canAccept}
                        onClick={() => void accept()}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-md border-2 border-dashed px-4 py-3 text-left transition-colors",
                          "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                          canAccept
                            ? "border-foreground/50 text-foreground hover:bg-accent"
                            : "cursor-not-allowed border-border bg-muted/50 text-muted-foreground",
                        )}
                      >
                        {accepting ? (
                          <Loader2 className="size-5 shrink-0 animate-spin" strokeWidth={1.5} />
                        ) : (
                          <PenLine className="size-5 shrink-0" strokeWidth={1.5} aria-hidden />
                        )}
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">Approuver la charte</span>
                          <span className="block text-xs">{approveHint}</span>
                        </span>
                      </button>
                      {acceptError ? (
                        <p className="flex items-center gap-2 text-xs text-destructive" role="alert">
                          <TriangleAlert className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                          L&apos;acceptation n&apos;a pas pu être enregistrée. Réessayez.
                        </p>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}

              <footer className="pt-2 text-right text-xs text-muted-foreground">
                {index + 1} / {PAGES.length}
              </footer>
            </article>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center justify-between" data-testid="charter-nav">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          Page {page} sur {PAGES.length}
        </p>
        <Button variant="link" size="sm" onClick={goToCartouche}>
          Aller à la signature
        </Button>
      </div>
    </div>
  );
}
