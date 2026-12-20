import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, NotebookPen, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/field-feedback";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageContainer } from "@/components/common/PageContainer";
import { useCaseNotes } from "@/hooks/useCaseNotes";
import { todayLocal } from "@/lib/dates/local-day";
import { formatDateFr } from "@/lib/format-date-fr";
import { cn } from "@/lib/cn";
import type { CaseNote } from "@/lib/api/caseNotes";

type Field = "title" | "met_at" | "body";
type Draft = Partial<Record<Field, string>>;

const TITLE_MAX = 200;
const BODY_MAX = 50_000;
const AUTOSAVE_DELAY_MS = 1500;

/** Valeur enregistrée d'un champ, telle que l'éditeur l'affiche (« » = pas de date). */
function savedValue(note: CaseNote, field: Field): string {
  return field === "met_at" ? (note.met_at ?? "") : note[field];
}

export function NotesTab() {
  const { id: caseId } = useParams<{ id: string }>();
  const { notes, loading, error, add, update, remove } = useCaseNotes(caseId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Texte saisi et pas encore enregistré, par note : il survit à un échec et à un changement de note.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);
  const [failedIds, setFailedIds] = useState<ReadonlySet<string>>(new Set());
  const [titleMissing, setTitleMissing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [focusBodyFor, setFocusBodyFor] = useState<string | null>(null);

  const selected = notes.find((n) => n.id === selectedId) ?? notes[0] ?? null;
  const selectedKey = selected?.id ?? null;

  // Nouvelle note : le curseur arrive dans le texte dès que la note est affichée.
  useEffect(() => {
    if (selectedKey !== null && focusBodyFor === selectedKey && bodyRef.current) {
      bodyRef.current.focus();
      setFocusBodyFor(null);
    }
  }, [selectedKey, focusBodyFor]);

  function select(id: string) {
    setSelectedId(id);
    setTitleMissing(false);
  }

  function valueOf(note: CaseNote, field: Field): string {
    return drafts[note.id]?.[field] ?? savedValue(note, field);
  }

  // Les brouillons et les notes sont aussi lus depuis des minuteurs et des écouteurs de fermeture :
  // on les garde dans des refs pour qu'ils voient toujours la dernière valeur.
  const draftsRef = useRef<Record<string, Draft>>({});
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const updateRef = useRef(update);
  updateRef.current = update;
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const inFlight = useRef(new Set<string>());

  function writeDrafts(next: Record<string, Draft>) {
    draftsRef.current = next;
    setDrafts(next);
  }

  function setDraft(note: CaseNote, field: Field, value: string) {
    writeDrafts({ ...draftsRef.current, [note.id]: { ...draftsRef.current[note.id], [field]: value } });
    setSavedNoteId(null);
    if (field === "title") setTitleMissing(false);
    // Enregistrement automatique 1,5 s après la dernière frappe (en plus du blur).
    const key = `${note.id}:${field}`;
    const pending = timers.current.get(key);
    if (pending) clearTimeout(pending);
    timers.current.set(
      key,
      setTimeout(() => {
        timers.current.delete(key);
        void saveField(note.id, field, false);
      }, AUTOSAVE_DELAY_MS),
    );
  }

  function clearDraft(noteId: string, field: Field, ifValue?: string) {
    const current = draftsRef.current[noteId];
    if (!current || (ifValue !== undefined && current[field] !== ifValue)) return;
    const { [field]: _dropped, ...rest } = current;
    const { [noteId]: _gone, ...others } = draftsRef.current;
    writeDrafts(Object.keys(rest).length > 0 ? { ...others, [noteId]: rest } : others);
  }

  /** `fromBlur` : seul le blur signale un titre vide (pas une frappe en cours). */
  async function saveField(noteId: string, field: Field, fromBlur: boolean) {
    const timerKey = `${noteId}:${field}`;
    const pending = timers.current.get(timerKey);
    if (pending) {
      clearTimeout(pending);
      timers.current.delete(timerKey);
    }
    const note = notesRef.current.find((n) => n.id === noteId);
    const draft = draftsRef.current[noteId]?.[field];
    if (!note || draft === undefined) return;
    if (draft === savedValue(note, field)) {
      clearDraft(noteId, field);
      return;
    }
    if (field === "title" && draft.trim() === "") {
      if (fromBlur) {
        clearDraft(noteId, field);
        setTitleMissing(true);
      }
      return;
    }
    const flightKey = `${timerKey}:${draft}`;
    if (inFlight.current.has(flightKey)) return;
    inFlight.current.add(flightKey);
    const patch =
      field === "met_at" ? { met_at: draft === "" ? null : draft } : field === "title" ? { title: draft.trim() } : { body: draft };
    try {
      await update(noteId, patch);
      clearDraft(noteId, field, draft);
      setFailedIds((prev) => {
        if (!prev.has(noteId)) return prev;
        const next = new Set(prev);
        next.delete(noteId);
        return next;
      });
      setSavedNoteId(noteId);
    } catch {
      setSavedNoteId(null);
      setFailedIds((prev) => new Set(prev).add(noteId));
    } finally {
      inFlight.current.delete(flightKey);
    }
  }

  function flushAll() {
    for (const [noteId, draft] of Object.entries(draftsRef.current)) {
      for (const field of Object.keys(draft) as Field[]) void saveField(noteId, field, false);
    }
  }
  const flushAllRef = useRef(flushAll);
  flushAllRef.current = flushAll;

  // Fermeture de la fenêtre, verrouillage, mise en veille : on enregistre ce qui reste.
  useEffect(() => {
    const onPageHide = () => flushAllRef.current();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushAllRef.current();
    };
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      // Démontage (changement d'onglet, verrouillage) : envoi direct, sans toucher à l'état du composant.
      for (const t of timers.current.values()) clearTimeout(t);
      timers.current.clear();
      for (const [noteId, draft] of Object.entries(draftsRef.current)) {
        const note = notesRef.current.find((n) => n.id === noteId);
        if (!note) continue;
        const patch: { title?: string; body?: string; met_at?: string | null } = {};
        if (draft.title !== undefined && draft.title.trim() !== "" && draft.title !== note.title) patch.title = draft.title.trim();
        if (draft.body !== undefined && draft.body !== note.body) patch.body = draft.body;
        if (draft.met_at !== undefined && draft.met_at !== (note.met_at ?? "")) patch.met_at = draft.met_at === "" ? null : draft.met_at;
        if (Object.keys(patch).length > 0) updateRef.current(noteId, patch).catch(() => undefined);
      }
    };
  }, []);

  async function createNote() {
    if (creating) return;
    setCreating(true);
    setCreateFailed(false);
    const today = todayLocal();
    try {
      const note = await add({ title: `Entretien du ${formatDateFr(today)}`, body: "", met_at: today });
      setFocusBodyFor(note.id);
      setSelectedId(note.id);
      setTitleMissing(false);
    } catch {
      setCreateFailed(true);
    } finally {
      setCreating(false);
    }
  }

  async function confirmDelete() {
    if (!selected || deleting) return;
    setDeleting(true);
    setDeleteFailed(false);
    try {
      await remove(selected.id);
      const { [selected.id]: _gone, ...others } = draftsRef.current;
      writeDrafts(others);
      setSelectedId(null);
      setConfirmingDelete(false);
    } catch {
      setDeleteFailed(true);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <PageContainer>
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-[15px] font-semibold text-foreground">Notes d'entretien</h2>
        <Button type="button" onClick={() => void createNote()} disabled={creating}>
          {creating ? <Loader2 className="animate-spin" strokeWidth={1.5} /> : <Plus strokeWidth={1.5} />}
          Nouvelle note d'entretien
        </Button>
      </div>
      {createFailed && (
        <p role="alert" className="text-[13px] text-destructive">
          La note n'a pas pu être créée. Réessayez.
        </p>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">Chargement des notes…</p>
      ) : error ? (
        <p role="alert" className="text-sm text-destructive">
          Les notes n'ont pas pu être chargées. Réessayez dans un instant.
        </p>
      ) : !selected ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-16 text-center">
          <NotebookPen className="size-8 text-muted-foreground" strokeWidth={1.5} />
          <p className="max-w-md text-sm text-muted-foreground">
            Aucune note. Consignez ici ce que dit votre client pendant un rendez-vous.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-[260px_minmax(0,1fr)]">
          <ul aria-label="Notes d'entretien" className="space-y-1">
            {notes.map((n) => {
              const active = n.id === selected.id;
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => select(n.id)}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "flex min-h-11 w-full flex-col items-start justify-center rounded-md border px-3 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active ? "border-border bg-muted" : "border-transparent hover:bg-muted/60",
                    )}
                  >
                    <span className="w-full truncate text-[13px] font-medium text-foreground">
                      {valueOf(n, "title") || n.title}
                    </span>
                    <span className="text-[12px] text-muted-foreground">
                      {n.met_at ? formatDateFr(n.met_at) : "Sans date"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <section aria-label="Note sélectionnée" className="min-w-0 space-y-4">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
              <div className="space-y-1.5">
                <Label htmlFor="note-title">Titre</Label>
                <Input
                  id="note-title"
                  value={valueOf(selected, "title")}
                  maxLength={TITLE_MAX}
                  aria-invalid={titleMissing ? true : undefined}
                  aria-describedby={titleMissing ? "note-title-error" : undefined}
                  onChange={(e) => setDraft(selected, "title", e.target.value)}
                  onBlur={() => void saveField(selected.id, "title", true)}
                />
                {titleMissing && <FieldError id="note-title-error">Donnez un titre à la note.</FieldError>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="note-met-at">Date de l'entretien</Label>
                <Input
                  id="note-met-at"
                  type="date"
                  value={valueOf(selected, "met_at")}
                  onChange={(e) => setDraft(selected, "met_at", e.target.value)}
                  onBlur={() => void saveField(selected.id, "met_at", true)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="note-body">Notes de l'entretien</Label>
              <Textarea
                id="note-body"
                ref={bodyRef}
                rows={16}
                value={valueOf(selected, "body")}
                maxLength={BODY_MAX}
                className="min-h-64 leading-relaxed"
                onChange={(e) => setDraft(selected, "body", e.target.value)}
                onBlur={() => void saveField(selected.id, "body", true)}
              />
            </div>

            <div className="flex min-h-9 items-center justify-between gap-4">
              <div>
                {failedIds.has(selected.id) ? (
                  <p role="alert" className="text-[13px] text-destructive">
                    La note n'a pas été enregistrée. Réessayez.
                  </p>
                ) : savedNoteId === selected.id ? (
                  <p role="status" className="text-[13px] text-muted-foreground">
                    Enregistré
                  </p>
                ) : null}
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDeleteFailed(false);
                  setConfirmingDelete(true);
                }}
              >
                <Trash2 strokeWidth={1.5} />
                Supprimer la note
              </Button>
            </div>
          </section>
        </div>
      )}

      <Dialog open={confirmingDelete} onOpenChange={(open) => !deleting && setConfirmingDelete(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer cette note ?</DialogTitle>
            <DialogDescription>Elle sera définitivement supprimée de l'affaire. Cette action est irréversible.</DialogDescription>
          </DialogHeader>
          {deleteFailed && (
            <p role="alert" className="text-[13px] text-destructive">
              La note n'a pas pu être supprimée. Réessayez.
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={deleting} onClick={() => setConfirmingDelete(false)}>
              Annuler
            </Button>
            <Button type="button" variant="destructive" disabled={deleting} onClick={() => void confirmDelete()}>
              Supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
