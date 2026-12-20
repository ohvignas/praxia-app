import { useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { Clock, Loader2, Play, Plus, Square, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { PageContainer } from "@/components/common/PageContainer";
import { useFeeAgreement } from "@/hooks/useFeeAgreement";
import { useStopwatch } from "@/hooks/useStopwatch";
import { useTimeEntries } from "@/hooks/useTimeEntries";
import { FeesExports } from "./FeesExports";
import { todayLocal } from "@/lib/dates/local-day";
import { formatDateFr } from "@/lib/format-date-fr";
import {
  billableAmountCents,
  billableMinutes,
  centsToInput,
  formatDuration,
  formatEuros,
  formatMinutesAsHhmm,
  parseDuration,
  parseEurosToCents,
  parsePercent,
  percentToInput,
  totalMinutes,
} from "@/lib/fees";
import type { FeeAgreement, FeeMode, TimeEntry } from "@/lib/api/caseFees";

const DESCRIPTION_MAX = 500;
const NOTES_MAX = 5000;
const DURATION_ERROR = "Saisissez une durée entre 1 minute et 24 h, par exemple 1:30 ou 90.";
const LONG_RUN_WARNING = "Le chronomètre a tourné plus de 12 heures. Vérifiez la durée avant d'enregistrer.";

const MODES: ReadonlyArray<{ id: FeeMode; label: string }> = [
  { id: "horaire", label: "Horaire" },
  { id: "forfait", label: "Forfait" },
  { id: "resultat", label: "Résultat" },
  { id: "mixte", label: "Mixte" },
];

/** 3725000 ms → « 1:02:05 ». */
function formatClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

interface TimeFormState {
  date: string;
  duration: string;
  description: string;
  billable: boolean;
}

const blankTimeForm = (): TimeFormState => ({ date: todayLocal(), duration: "", description: "", billable: true });

/** Un onglet par affaire : changer d'affaire repart d'un formulaire vierge. */
export function FeesTab() {
  const { id: caseId } = useParams<{ id: string }>();
  return <FeesTabContent key={caseId} caseId={caseId} />;
}

function FeesTabContent({ caseId }: { caseId: string | undefined }) {
  const timeEntries = useTimeEntries(caseId);
  const fees = useFeeAgreement(caseId);
  const stopwatch = useStopwatch(caseId ?? "");

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<TimeFormState>(blankTimeForm);
  const understood = parseDuration(form.duration);
  const [durationInvalid, setDurationInvalid] = useState(false);
  const [dateMissing, setDateMissing] = useState(false);
  const [longRun, setLongRun] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [toDelete, setToDelete] = useState<TimeEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);

  const { entries } = timeEntries;
  const total = totalMinutes(entries);
  const billable = billableMinutes(entries);
  const estimate = billableAmountCents(entries, fees.agreement);

  function openForm(patch: Partial<TimeFormState> = {}) {
    setForm((prev) => ({ ...(formOpen ? prev : blankTimeForm()), ...patch }));
    setDurationInvalid(false);
    setDateMissing(false);
    setSaveFailed(false);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setLongRun(false);
  }

  function stopTimer() {
    const { minutes, needsConfirm } = stopwatch.stop();
    openForm({ date: todayLocal(), duration: formatMinutesAsHhmm(minutes) });
    setLongRun(needsConfirm);
  }

  async function submitTime(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const minutes = parseDuration(form.duration);
    setDurationInvalid(minutes === null);
    setDateMissing(form.date === "");
    if (minutes === null || form.date === "") return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await timeEntries.add({
        work_date: form.date,
        minutes,
        description: form.description.trim(),
        billable: form.billable,
      });
      closeForm();
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!toDelete || deleting) return;
    setDeleting(true);
    setDeleteFailed(false);
    try {
      await timeEntries.remove(toDelete.id);
      setToDelete(null);
    } catch {
      setDeleteFailed(true);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <PageContainer>
      <h2 className="text-[15px] font-semibold text-foreground">Temps &amp; honoraires</h2>

      <Card className="space-y-3 p-5">
        <h3 className="text-sm font-semibold text-foreground">Chronomètre</h3>
        <div className="flex flex-wrap items-center gap-4">
          <p role="timer" aria-live="off" className="min-w-24 text-2xl font-semibold tabular-nums text-foreground">
            {formatClock(stopwatch.elapsedMs)}
          </p>
          {stopwatch.running ? (
            <Button type="button" onClick={stopTimer}>
              <Square strokeWidth={1.5} />
              Arrêter
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={stopwatch.start}>
              <Play strokeWidth={1.5} />
              Démarrer
            </Button>
          )}
          {stopwatch.running && (
            <p role="status" className="text-[13px] text-muted-foreground">
              Chronomètre en cours
            </p>
          )}
        </div>
      </Card>

      {formOpen ? (
        <Card className="space-y-4 p-5">
          <h3 className="text-sm font-semibold text-foreground">Ajouter du temps</h3>
          {longRun && (
            <p role="alert" className="text-[13px] text-destructive">
              {LONG_RUN_WARNING}
            </p>
          )}
          <form className="space-y-4" onSubmit={(e) => void submitTime(e)} noValidate>
            <div className="grid gap-4 sm:grid-cols-[180px_160px_minmax(0,1fr)]">
              <div className="space-y-1.5">
                <Label htmlFor="time-date">Date</Label>
                <Input
                  id="time-date"
                  type="date"
                  value={form.date}
                  aria-invalid={dateMissing ? true : undefined}
                  aria-describedby={dateMissing ? "time-date-error" : undefined}
                  onChange={(e) => {
                    setForm({ ...form, date: e.target.value });
                    setDateMissing(false);
                  }}
                />
                {dateMissing && (
                  <div role="alert">
                    <FieldError id="time-date-error">Indiquez le jour travaillé.</FieldError>
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="time-duration">Durée (h:mm ou minutes)</Label>
                <Input
                  id="time-duration"
                  inputMode="numeric"
                  placeholder="1:30"
                  value={form.duration}
                  aria-invalid={durationInvalid ? true : undefined}
                  aria-describedby={
                    [durationInvalid ? "time-duration-error" : null, understood !== null ? "time-duration-hint" : null]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                  onChange={(e) => {
                    setForm({ ...form, duration: e.target.value });
                    setDurationInvalid(false);
                    setLongRun(false);
                  }}
                />
                {/* « 2 » vaut 2 minutes, pas 2 heures : l'aperçu le dit avant l'enregistrement. */}
                {understood !== null && !durationInvalid && (
                  <p id="time-duration-hint" className="text-[12px] text-muted-foreground">
                    Durée comprise : {formatDuration(understood)}.
                  </p>
                )}
                {durationInvalid && (
                  <div role="alert">
                    <FieldError id="time-duration-error">{DURATION_ERROR}</FieldError>
                  </div>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="time-description">Description</Label>
                <Input
                  id="time-description"
                  value={form.description}
                  maxLength={DESCRIPTION_MAX}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="time-billable"
                checked={form.billable}
                onCheckedChange={(checked) => setForm({ ...form, billable: checked })}
              />
              <Label htmlFor="time-billable">Facturable</Label>
            </div>
            {saveFailed && (
              <p role="alert" className="text-[13px] text-destructive">
                Le temps n'a pas pu être enregistré. Réessayez.
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="animate-spin" strokeWidth={1.5} />}
                Enregistrer le temps
              </Button>
              <Button type="button" variant="outline" disabled={saving} onClick={closeForm}>
                Annuler
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <div>
          <Button type="button" onClick={() => openForm()}>
            <Plus strokeWidth={1.5} />
            Ajouter du temps
          </Button>
        </div>
      )}

      <section aria-label="Temps passé" className="space-y-3">
        {timeEntries.loading ? (
          <p className="text-sm text-muted-foreground">Chargement du temps passé…</p>
        ) : timeEntries.error ? (
          <p role="alert" className="text-sm text-destructive">
            Le temps passé n'a pas pu être chargé. Réessayez dans un instant.
          </p>
        ) : entries.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-border py-12 text-center">
            <Clock className="size-8 text-muted-foreground" strokeWidth={1.5} />
            <p className="max-w-md text-sm text-muted-foreground">Aucun temps saisi pour cette affaire.</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table aria-label="Temps passé" className="w-full text-left text-[13px]">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">Date</th>
                    <th scope="col" className="px-3 py-2 font-medium">Description</th>
                    <th scope="col" className="px-3 py-2 font-medium">Durée</th>
                    <th scope="col" className="px-3 py-2 font-medium">Facturable</th>
                    <th scope="col" className="w-12 px-3 py-2">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id} className="border-t border-border">
                      <td className="whitespace-nowrap px-3 py-2">{formatDateFr(entry.work_date)}</td>
                      <td className="px-3 py-2">{entry.description}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatDuration(entry.minutes)}</td>
                      <td className="px-3 py-2">{entry.billable ? "Oui" : "Non"}</td>
                      <td className="px-3 py-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Supprimer la saisie ${
                            entry.description ? `« ${entry.description} »` : `du ${formatDateFr(entry.work_date)}`
                          }`}
                          onClick={() => {
                            setDeleteFailed(false);
                            setToDelete(entry);
                          }}
                        >
                          <Trash2 strokeWidth={1.5} />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px]">
              <p className="font-semibold text-foreground">Total : {formatDuration(total)}</p>
              {billable !== total && (
                <span className="text-muted-foreground">dont facturable : {formatDuration(billable)}</span>
              )}
              {estimate !== null && (
                <p className="text-foreground">Montant estimé : {formatEuros(estimate)} HT</p>
              )}
            </div>
          </>
        )}
      </section>

      <AgreementCard agreement={fees.agreement} loading={fees.loading} error={fees.error} save={fees.save} />

      <FeesExports caseId={caseId} feeMode={fees.agreement?.mode ?? null} />

      <Dialog open={toDelete !== null} onOpenChange={(open) => !deleting && !open && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer cette saisie ?</DialogTitle>
            <DialogDescription>
              {toDelete
                ? `${formatDateFr(toDelete.work_date)} · ${formatDuration(toDelete.minutes)}. Elle sera définitivement supprimée de l'affaire. Cette action est irréversible.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {deleteFailed && (
            <p role="alert" className="text-[13px] text-destructive">
              La saisie n'a pas pu être supprimée. Réessayez.
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={deleting} onClick={() => setToDelete(null)}>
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

interface AgreementForm {
  mode: FeeMode;
  hourly: string;
  flat: string;
  success: string;
  vat: string;
  signedAt: string;
  notes: string;
}

type AgreementField = "hourly" | "flat" | "success" | "vat";

const fromAgreement = (a: FeeAgreement | null): AgreementForm => ({
  mode: a?.mode ?? "horaire",
  hourly: a?.hourly_rate_cents != null ? centsToInput(a.hourly_rate_cents) : "",
  flat: a?.flat_fee_cents != null ? centsToInput(a.flat_fee_cents) : "",
  success: a?.success_fee_pct != null ? percentToInput(a.success_fee_pct) : "",
  // Jamais de TVA présumée : vide tant que l'avocat ne l'a pas saisie.
  vat: a?.vat_rate_pct != null ? percentToInput(a.vat_rate_pct) : "",
  signedAt: a?.signed_at ?? "",
  notes: a?.notes ?? "",
});

const FIELD_ERRORS: Record<AgreementField, string> = {
  hourly: "Saisissez un montant en euros, par exemple 150 ou 150,50.",
  flat: "Saisissez un montant en euros, par exemple 1 200 ou 1 200,50.",
  success: "Saisissez un pourcentage entre 0 et 100, par exemple 10 ou 7,5.",
  vat: "Saisissez un pourcentage entre 0 et 100, par exemple 20.",
};

function AgreementCard(props: {
  agreement: FeeAgreement | null;
  loading: boolean;
  error: Error | null;
  save: (input: Omit<FeeAgreement, "case_id" | "updated_at">) => Promise<FeeAgreement>;
}) {
  const { agreement, loading, error, save } = props;
  // Le formulaire reprend la convention enregistrée dès qu'elle est chargée.
  const [loadedFor, setLoadedFor] = useState<FeeAgreement | null | undefined>(undefined);
  const [form, setForm] = useState<AgreementForm>(() => fromAgreement(null));
  if (!loading && loadedFor === undefined) {
    setLoadedFor(agreement);
    setForm(fromAgreement(agreement));
  }
  const [invalid, setInvalid] = useState<ReadonlySet<AgreementField>>(new Set());
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);

  const hourly = form.mode === "horaire" || form.mode === "mixte";
  const flat = form.mode === "forfait" || form.mode === "mixte";
  const success = form.mode === "resultat" || form.mode === "mixte";

  function edit(patch: Partial<AgreementForm>, field?: AgreementField) {
    setForm({ ...form, ...patch });
    setSaved(false);
    if (field && invalid.has(field)) {
      const next = new Set(invalid);
      next.delete(field);
      setInvalid(next);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const bad = new Set<AgreementField>();
    const euros = (field: AgreementField, text: string): number | null => {
      if (text.trim() === "") return null;
      const cents = parseEurosToCents(text);
      if (Number.isNaN(cents)) bad.add(field);
      return cents;
    };
    const percent = (field: AgreementField, text: string): number | null => {
      if (text.trim() === "") return null;
      const pct = parsePercent(text);
      if (Number.isNaN(pct)) bad.add(field);
      return pct;
    };
    const hourlyCents = hourly ? euros("hourly", form.hourly) : null;
    const flatCents = flat ? euros("flat", form.flat) : null;
    const successPct = success ? percent("success", form.success) : null;
    const vatPct = percent("vat", form.vat);
    setInvalid(bad);
    if (bad.size > 0) return;
    setSaving(true);
    setFailed(false);
    setSaved(false);
    try {
      await save({
        mode: form.mode,
        hourly_rate_cents: hourlyCents,
        flat_fee_cents: flatCents,
        success_fee_pct: successPct,
        vat_rate_pct: vatPct,
        signed_at: form.signedAt === "" ? null : form.signedAt,
        notes: form.notes.trim() === "" ? null : form.notes,
      });
      setSaved(true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  const fieldProps = (field: AgreementField, id: string) => ({
    id,
    inputMode: "decimal" as const,
    "aria-invalid": invalid.has(field) ? true : undefined,
    "aria-describedby": invalid.has(field) ? `${id}-error` : undefined,
  });
  const fieldError = (field: AgreementField, id: string) =>
    invalid.has(field) && (
      <div role="alert">
        <FieldError id={`${id}-error`}>{FIELD_ERRORS[field]}</FieldError>
      </div>
    );

  return (
    <Card className="space-y-4 p-5">
      <h3 className="text-sm font-semibold text-foreground">Convention d'honoraires</h3>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          La convention d'honoraires n'a pas pu être chargée. Réessayez dans un instant.
        </p>
      ) : loading ? (
        <p className="text-sm text-muted-foreground">Chargement de la convention…</p>
      ) : (
        <form className="space-y-4" onSubmit={(e) => void submit(e)} noValidate>
          <div className="space-y-1.5">
            <span id="fee-mode-label" className="text-sm font-medium leading-none">
              Mode de facturation
            </span>
            <div role="group" aria-labelledby="fee-mode-label" className="flex flex-wrap gap-2">
              {MODES.map((m) => (
                <Button
                  key={m.id}
                  type="button"
                  variant={form.mode === m.id ? "default" : "outline"}
                  aria-pressed={form.mode === m.id}
                  onClick={() => edit({ mode: m.id })}
                >
                  {m.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {hourly && (
              <div className="space-y-1.5">
                <Label htmlFor="fee-hourly">Taux horaire (€ HT)</Label>
                <Input {...fieldProps("hourly", "fee-hourly")} value={form.hourly} onChange={(e) => edit({ hourly: e.target.value }, "hourly")} />
                {fieldError("hourly", "fee-hourly")}
              </div>
            )}
            {flat && (
              <div className="space-y-1.5">
                <Label htmlFor="fee-flat">Forfait (€ HT)</Label>
                <Input {...fieldProps("flat", "fee-flat")} value={form.flat} onChange={(e) => edit({ flat: e.target.value }, "flat")} />
                {fieldError("flat", "fee-flat")}
              </div>
            )}
            {success && (
              <div className="space-y-1.5">
                <Label htmlFor="fee-success">Honoraire de résultat (%)</Label>
                <Input {...fieldProps("success", "fee-success")} value={form.success} onChange={(e) => edit({ success: e.target.value }, "success")} />
                {fieldError("success", "fee-success")}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="fee-vat">TVA (%)</Label>
              <Input {...fieldProps("vat", "fee-vat")} placeholder="ex. 20" value={form.vat} onChange={(e) => edit({ vat: e.target.value }, "vat")} />
              {fieldError("vat", "fee-vat")}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fee-signed-at">Date de signature</Label>
              <Input
                id="fee-signed-at"
                type="date"
                value={form.signedAt}
                onChange={(e) => edit({ signedAt: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="fee-notes">Notes</Label>
            <Textarea
              id="fee-notes"
              rows={3}
              value={form.notes}
              maxLength={NOTES_MAX}
              onChange={(e) => edit({ notes: e.target.value })}
            />
          </div>

          <div className="flex min-h-9 items-center gap-4">
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" strokeWidth={1.5} />}
              Enregistrer la convention
            </Button>
            {failed ? (
              <p role="alert" className="text-[13px] text-destructive">
                La convention n'a pas été enregistrée. Réessayez.
              </p>
            ) : saved ? (
              <p role="status" className="text-[13px] text-muted-foreground">
                Convention enregistrée
              </p>
            ) : null}
          </div>
        </form>
      )}
    </Card>
  );
}
