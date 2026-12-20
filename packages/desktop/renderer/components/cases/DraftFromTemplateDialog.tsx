import { useEffect, useRef, useState } from "react";
import { Copy, FileDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { exportCaseDocx } from "@/lib/api/exports";
import {
  fillTemplate,
  listTemplates,
  TEMPLATE_BODY_MAX,
  TEMPLATE_FIELD_LABELS,
  TEMPLATE_KIND_LABELS,
  type DocumentTemplate,
} from "@/lib/api/templates";
import { downloadBlob } from "@/lib/download";
import { useDiscardGuard } from "@/hooks/useDiscardGuard";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { countToComplete, exportDoneMessage, toCompleteMark, toCompleteWarning } from "@/lib/to-complete";

export interface DraftFromTemplateDialogProps {
  open: boolean;
  caseId: string;
  onClose: () => void;
}

/** Le Word garde chaque ligne du modèle (adresse, signature) : un saut simple devient un saut de ligne. */
function toExportMarkdown(text: string): string {
  return text.replace(/([^\n])\n(?!\n)/g, "$1  \n");
}


export function DraftFromTemplateDialog({ open, caseId, onClose }: DraftFromTemplateDialogProps) {
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [templateId, setTemplateId] = useState("");
  const [filling, setFilling] = useState(false);
  const [fillFailed, setFillFailed] = useState(false);
  const [text, setText] = useState("");
  // Texte tel que rempli par le modèle : s'il a été retouché, fermer demande confirmation.
  const [filledText, setFilledText] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const [exportedFile, setExportedFile] = useState<string | null>(null);
  const [confirmExport, setConfirmExport] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  // Texte déjà copié ou exporté : il existe ailleurs, fermer ou changer de modèle ne le perd plus.
  const [keptText, setKeptText] = useState<string | null>(null);
  // Modèle demandé alors que le texte est retouché : en attente de confirmation.
  const [pendingTemplate, setPendingTemplate] = useState<string | null>(null);
  // Une réponse tardive d'un ancien choix ne doit pas écraser le dernier.
  const fillSeq = useRef(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fillSeq.current += 1;
    setTemplateId("");
    setText("");
    setFilledText("");
    setMissing([]);
    setFillFailed(false);
    setExportFailed(false);
    setExportedFile(null);
    setCopied(false);
    setCopyFailed(false);
    setKeptText(null);
    setPendingTemplate(null);
    setLoadFailed(false);
    setLoading(true);
    listTemplates()
      .then((res) => {
        if (cancelled) return;
        setTemplates(res.data);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadFailed(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const selected = templates.find((t) => t.id === templateId) ?? null;
  // Un champ disparaît de la liste dès que son marqueur n'est plus dans le texte.
  const toComplete = missing.filter((f) => text.includes(toCompleteMark(f)));

  // Retouches de l'avocat ni copiées ni exportées.
  const edited = text !== filledText && text !== keptText;

  function choose(id: string) {
    if (id === templateId) return;
    if (edited) {
      setPendingTemplate(id);
      return;
    }
    void applyTemplate(id);
  }

  async function applyTemplate(id: string) {
    setTemplateId(id);
    setKeptText(null);
    setExportFailed(false);
    setExportedFile(null);
    setCopied(false);
    setCopyFailed(false);
    setFillFailed(false);
    if (id === "") {
      fillSeq.current += 1;
      setText("");
      setFilledText("");
      setMissing([]);
      return;
    }
    const seq = ++fillSeq.current;
    setFilling(true);
    try {
      const filled = await fillTemplate(caseId, id);
      if (seq !== fillSeq.current) return;
      setText(filled.text);
      setFilledText(filled.text);
      setMissing(filled.missing);
    } catch {
      if (seq !== fillSeq.current) return;
      setText("");
      setFilledText("");
      setMissing([]);
      setFillFailed(true);
    } finally {
      if (seq === fillSeq.current) setFilling(false);
    }
  }

  // Des repères restent : on prévient avant d'exporter (le Word les garderait tels quels).
  function requestExport() {
    if (!selected || exporting || text.trim() === "") return;
    if (countToComplete(text) > 0) {
      setConfirmExport(true);
      return;
    }
    void exportWord();
  }

  async function exportWord() {
    if (!selected || exporting || text.trim() === "") return;
    setExporting(true);
    setExportFailed(false);
    setExportedFile(null);
    try {
      const { blob, filename } = await exportCaseDocx(caseId, {
        kind: "free",
        markdown: toExportMarkdown(text),
        title: selected.name,
      });
      downloadBlob(blob, filename);
      setExportedFile(filename);
      setKeptText(text);
    } catch {
      setExportFailed(true);
    } finally {
      setExporting(false);
    }
  }

  async function copy() {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setKeptText(text);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  }

  const canAct = selected !== null && !filling && text.trim() !== "";
  const { requestClose, discardDialog } = useDiscardGuard(edited, onClose);

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && requestClose()}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Rédiger depuis un modèle</DialogTitle>
            <DialogDescription>
              Le modèle est rempli avec les informations de l'affaire. Relisez et complétez le texte avant de l'exporter.
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Chargement des modèles…
            </p>
          ) : loadFailed ? (
            <p role="alert" className="text-[13px] text-destructive">
              Les modèles n'ont pas pu être chargés. Réessayez dans un instant.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="draft-template">Modèle</Label>
                <select
                  id="draft-template"
                  value={templateId}
                  onChange={(e) => choose(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <option value="">Choisir un modèle</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({TEMPLATE_KIND_LABELS[t.kind].toLowerCase()})
                    </option>
                  ))}
                </select>
                {selected && (
                  <p className="text-[12.5px] text-muted-foreground">
                    Changer de modèle remplace le texte ci-dessous (confirmation demandée s'il a été retouché).
                  </p>
                )}
              </div>

              {fillFailed && (
                <p role="alert" className="text-[13px] text-destructive">
                  Le modèle n'a pas pu être rempli. Réessayez.
                </p>
              )}

              {filling ? (
                <p role="status" className="text-sm text-muted-foreground">
                  Préparation du texte…
                </p>
              ) : (
                selected && (
                  <>
                    {toComplete.length > 0 && (
                      <section aria-label="Champs à compléter" className="space-y-1.5 rounded-md border border-border bg-muted/40 p-3">
                        <h3 className="text-[13px] font-medium text-foreground">Champs à compléter</h3>
                        <ul className="list-inside list-disc text-[12.5px] text-muted-foreground">
                          {toComplete.map((f) => (
                            <li key={f}>{TEMPLATE_FIELD_LABELS[f] ?? f}</li>
                          ))}
                        </ul>
                      </section>
                    )}
                    <div className="space-y-1.5">
                      <Label htmlFor="draft-text">Texte du document</Label>
                      <Textarea
                        id="draft-text"
                        rows={16}
                        value={text}
                        maxLength={TEMPLATE_BODY_MAX}
                        className="min-h-64 leading-relaxed"
                        onChange={(e) => {
                          setText(e.target.value);
                          setCopied(false);
                          setExportedFile(null);
                        }}
                      />
                    </div>
                  </>
                )
              )}

              {exportFailed && (
                <p role="alert" className="text-[13px] text-destructive">
                  Le fichier Word n'a pas pu être créé. Réessayez.
                </p>
              )}
              {exportedFile && (
                <p role="status" className="text-[13px] text-muted-foreground">
                  {exportDoneMessage(exportedFile)}
                </p>
              )}
              {copyFailed && (
                <p role="alert" className="text-[13px] text-destructive">
                  Le texte n'a pas pu être copié.
                </p>
              )}
              {copied && (
                <p role="status" className="text-[13px] text-muted-foreground">
                  Copié
                </p>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={requestClose}>
              Fermer
            </Button>
            <Button type="button" variant="outline" disabled={!canAct} onClick={() => void copy()}>
              <Copy strokeWidth={1.5} />
              Copier
            </Button>
            <Button type="button" disabled={!canAct || exporting} onClick={requestExport}>
              {exporting ? <Loader2 className="animate-spin" strokeWidth={1.5} /> : <FileDown strokeWidth={1.5} />}
              Exporter en Word
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {discardDialog}
      <ConfirmDialog
        open={confirmExport}
        onOpenChange={setConfirmExport}
        title="Des champs restent à compléter"
        description={toCompleteWarning(countToComplete(text))}
        confirmLabel="Exporter quand même"
        cancelLabel="Revenir au texte"
        alert
        onConfirm={() => void exportWord()}
      />
      <ConfirmDialog
        open={pendingTemplate !== null}
        onOpenChange={(next) => {
          if (!next) setPendingTemplate(null);
        }}
        title="Remplacer le texte retouché ?"
        description="Vos modifications seront remplacées par le nouveau modèle. Copiez ou exportez le texte d'abord pour le garder."
        confirmLabel="Remplacer le texte"
        cancelLabel="Garder mon texte"
        alert
        destructive
        onConfirm={() => {
          const id = pendingTemplate;
          setPendingTemplate(null);
          if (id !== null) void applyTemplate(id);
        }}
      />
    </>
  );
}
