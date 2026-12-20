import { useCallback, useEffect, useState } from "react";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { Section2 } from "@/components/settings/Section2";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldError, RequiredMark } from "@/components/ui/field-feedback";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createTemplate,
  deleteTemplate,
  listTemplates,
  TEMPLATE_BODY_MAX,
  TEMPLATE_FIELD_LABELS,
  TEMPLATE_KIND_LABELS,
  TEMPLATE_KINDS,
  TEMPLATE_NAME_MAX,
  updateTemplate,
  type DocumentTemplate,
  type TemplateKind,
} from "@/lib/api/templates";

type Editing = { mode: "create" } | { mode: "edit"; template: DocumentTemplate };

const SELECT_CLASS =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const COPY_SUFFIX = " (copie)";

function TemplateEditor({
  editing,
  onClose,
  onSaved,
}: {
  editing: Editing | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<TemplateKind>("courrier");
  const [body, setBody] = useState("");
  const [nameMissing, setNameMissing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const template = editing?.mode === "edit" ? editing.template : null;
  useEffect(() => {
    if (!editing) return;
    setName(template?.name ?? "");
    setKind(template?.kind ?? "courrier");
    setBody(template?.body ?? "");
    setNameMissing(false);
    setFailed(false);
    setSaving(false);
  }, [editing, template]);

  async function save() {
    if (saving) return;
    if (name.trim() === "") {
      setNameMissing(true);
      return;
    }
    setSaving(true);
    setFailed(false);
    try {
      const input = { name: name.trim(), kind, body };
      if (template) await updateTemplate(template.id, input);
      else await createTemplate(input);
      onSaved("Modèle enregistré.");
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={editing !== null} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{template ? "Modifier le modèle" : "Nouveau modèle"}</DialogTitle>
          <DialogDescription>
            Écrivez le texte type. Un champ entre doubles accolades est remplacé par les informations de l'affaire.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
            <div className="space-y-1.5">
              <Label htmlFor="template-name">
                Nom <RequiredMark />
              </Label>
              <Input
                id="template-name"
                value={name}
                maxLength={TEMPLATE_NAME_MAX}
                aria-required="true"
                aria-invalid={nameMissing ? true : undefined}
                aria-describedby={nameMissing ? "template-name-error" : undefined}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameMissing(false);
                }}
              />
              {nameMissing && <FieldError id="template-name-error">Donnez un nom au modèle.</FieldError>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="template-kind">Type</Label>
              <select
                id="template-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as TemplateKind)}
                className={SELECT_CLASS}
              >
                {TEMPLATE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {TEMPLATE_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="template-body">Texte du modèle</Label>
            <Textarea
              id="template-body"
              rows={14}
              value={body}
              maxLength={TEMPLATE_BODY_MAX}
              className="min-h-56 leading-relaxed"
              aria-describedby="template-fields-help"
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <div id="template-fields-help" className="space-y-1 text-[12.5px] text-muted-foreground">
            <p>Champs disponibles :</p>
            <ul className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
              {Object.entries(TEMPLATE_FIELD_LABELS).map(([field, label]) => (
                <li key={field}>
                  <code className="rounded bg-muted px-1 font-mono text-[11.5px] text-foreground">{`{{${field}}}`}</code>{" "}
                  {label}
                </li>
              ))}
            </ul>
          </div>
          {failed && (
            <p role="alert" className="text-[13px] text-destructive">
              Le modèle n'a pas pu être enregistré. Réessayez.
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" disabled={saving}>
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TemplatesSection() {
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionFailed, setActionFailed] = useState<string | null>(null);
  const [duplicating, setDuplicating] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<DocumentTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      const res = await listTemplates();
      setTemplates(res.data);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function duplicate(t: DocumentTemplate) {
    if (duplicating) return;
    setDuplicating(t.id);
    setActionFailed(null);
    setNotice(null);
    try {
      const copy = await createTemplate({
        name: `${t.name.slice(0, TEMPLATE_NAME_MAX - COPY_SUFFIX.length)}${COPY_SUFFIX}`,
        kind: t.kind,
        body: t.body,
      });
      await reload();
      setEditing({ mode: "edit", template: copy });
    } catch {
      setActionFailed("Le modèle n'a pas pu être dupliqué. Réessayez.");
    } finally {
      setDuplicating(null);
    }
  }

  async function confirmDelete() {
    if (!toDelete || deleting) return;
    setDeleting(true);
    setDeleteFailed(false);
    try {
      await deleteTemplate(toDelete.id);
      setToDelete(null);
      setNotice("Modèle supprimé.");
      await reload();
    } catch {
      setDeleteFailed(true);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Section2
      title="Modèles de documents"
      description="Courriers et actes types, remplis avec les informations de l'affaire. Les modèles intégrés donnent la structure : vous rédigez le fond."
      right={
        <Button
          type="button"
          onClick={() => {
            setNotice(null);
            setEditing({ mode: "create" });
          }}
        >
          <Plus strokeWidth={1.5} />
          Nouveau modèle
        </Button>
      }
    >
      <div className="max-w-[640px] space-y-3">
        {notice && (
          <p role="status" className="text-[13px] text-muted-foreground">
            {notice}
          </p>
        )}
        {actionFailed && (
          <p role="alert" className="text-[13px] text-destructive">
            {actionFailed}
          </p>
        )}
        {loading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Chargement des modèles…
          </p>
        ) : loadFailed ? (
          <p role="alert" className="text-sm text-destructive">
            Les modèles n'ont pas pu être chargés. Réessayez dans un instant.
          </p>
        ) : (
          <ul aria-label="Modèles de documents" className="space-y-2">
            {templates.map((t) => (
              <li
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="truncate text-[13.5px] font-medium text-foreground">{t.name}</span>
                  <Badge variant="outline">{TEMPLATE_KIND_LABELS[t.kind]}</Badge>
                  {t.is_builtin && <Badge variant="secondary">Modèle intégré</Badge>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {t.is_builtin ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Dupliquer ${t.name}`}
                      disabled={duplicating !== null}
                      onClick={() => void duplicate(t)}
                    >
                      <Copy strokeWidth={1.5} />
                      Dupliquer
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Modifier ${t.name}`}
                        onClick={() => {
                          setNotice(null);
                          setEditing({ mode: "edit", template: t });
                        }}
                      >
                        <Pencil strokeWidth={1.5} />
                        Modifier
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Supprimer ${t.name}`}
                        onClick={() => {
                          setDeleteFailed(false);
                          setToDelete(t);
                        }}
                      >
                        <Trash2 strokeWidth={1.5} />
                        Supprimer
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <TemplateEditor
        editing={editing}
        onClose={() => setEditing(null)}
        onSaved={(message) => {
          setEditing(null);
          setNotice(message);
          void reload();
        }}
      />

      <Dialog open={toDelete !== null} onOpenChange={(open) => !open && !deleting && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Supprimer ce modèle ?</DialogTitle>
            <DialogDescription>
              Le modèle « {toDelete?.name} » sera définitivement supprimé. Cette action est irréversible.
            </DialogDescription>
          </DialogHeader>
          {deleteFailed && (
            <p role="alert" className="text-[13px] text-destructive">
              Le modèle n'a pas pu être supprimé. Réessayez.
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
    </Section2>
  );
}
