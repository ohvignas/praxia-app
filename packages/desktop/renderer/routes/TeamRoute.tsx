import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bot, Lock, Plus } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageContainer } from "@/components/common/PageContainer";
import { useAgentDefs } from "@/hooks/useAgentDefs";
import { usePremium } from "@/hooks/usePremium";
import { createAgentDef, updateAgentDef } from "@/lib/api/agents";
import { stepCountLabel, summarizeGraph } from "@/lib/agents/graph";
import { AGENT_TEMPLATES } from "@/lib/agents/templates";
import { messageUtilisateur } from "@/lib/api/user-message";

const STATUS_LABEL: Record<string, string> = { active: "Publié", paused: "En pause", draft: "Brouillon" };

export function TeamRoute() {
  const agents = useAgentDefs();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [prompt, setPrompt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { premium, loading: premiumLoading } = usePremium();

  const canCreate = name.trim().length > 0 && prompt.trim().length > 0 && !submitting;

  const onCreate = async () => {
    if (!canCreate) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await createAgentDef({
        name: name.trim(),
        description: description.trim(),
        system_prompt: prompt.trim(),
      });
      setName("");
      setDescription("");
      setPrompt("");
      setOpen(false);
      agents.reload();
      navigate(`/agent-builder/${created.id}`);
    } catch (err) {
      setError(`Création impossible. ${messageUtilisateur(err)}`);
    } finally {
      setSubmitting(false);
    }
  };

  const createFromTemplate = async (t: (typeof AGENT_TEMPLATES)[number]) => {
    const locked = t.tier === "premium" && !premium;
    if (locked) {
      void window.praxia?.openPortal?.("/compte");
      return;
    }
    if (submitting || premiumLoading) return;
    setSubmitting(true);
    setError(null);
    try {
      const systemPrompt = "Tu es un agent du cabinet.";
      const created = await createAgentDef({ name: t.name, description: t.description, system_prompt: systemPrompt });
      await updateAgentDef(created.id, {
        name: t.name,
        description: t.description,
        system_prompt: systemPrompt,
        model: "praxia-local",
        graph: t.graph,
        status: "draft",
      });
      agents.reload();
      navigate(`/agent-builder/${created.id}`);
    } catch (err) {
      setError(`Création impossible. ${messageUtilisateur(err)}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageContainer>
      <div className="flex items-start justify-between gap-4">
        <PageHeader
          title="Assistants IA"
          description="Des assistants spécialisés que vous lancez vous-même sur une affaire."
        />
        <Button type="button" size="sm" onClick={() => setOpen((v) => !v)}>
          <Plus strokeWidth={1.5} />
          Nouvel assistant
        </Button>
      </div>

      {open && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="agent-name">Nom</Label>
              <Input id="agent-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sentinelle" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="agent-desc">Description</Label>
              <Input id="agent-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Veille jurisprudentielle" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agent-prompt">Instructions (prompt système)</Label>
            <textarea
              id="agent-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={4}
              placeholder="Tu es un agent qui…"
              className="w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
          {error && <p className="text-[12.5px] text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button type="button" size="sm" onClick={() => { void onCreate(); }} disabled={!canCreate}>
              Créer l'agent
            </Button>
          </div>
          <div className="border-t border-border pt-3 space-y-2">
            <p className="text-[12.5px] text-muted-foreground">Partir d'un modèle</p>
            <div className="flex flex-wrap gap-2">
              {AGENT_TEMPLATES.map((t) => {
                const locked = t.tier === "premium" && !premium;
                return (
                  <Button
                    key={t.id}
                    type="button"
                    variant={locked ? "secondary" : "outline"}
                    size="sm"
                    disabled={submitting || premiumLoading}
                    onClick={() => { void createFromTemplate(t); }}
                    title={locked ? "Disponible avec Praxia Premium. Ouvrir le portail compte." : t.description}
                  >
                    {locked && <Lock className="size-3" strokeWidth={1.5} />}
                    {t.name}
                    {t.tier === "premium" && <span className="text-[10px] text-muted-foreground">Premium</span>}
                  </Button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {agents.loading ? (
        <p className="text-sm text-muted-foreground">Chargement…</p>
      ) : agents.error ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-destructive">
            Les agents n'ont pas pu être chargés. {messageUtilisateur(agents.error)}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={agents.reload}>
            Réessayer
          </Button>
        </div>
      ) : agents.data.length === 0 ? (
        <EmptyState
          icon={Bot}
          title="Aucun agent"
          description="Créez votre premier assistant avec le bouton « Nouvel assistant »."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {agents.data.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => navigate(`/agent-builder/${a.id}`)}
              className="flex flex-col gap-2.5 rounded-lg border border-border bg-card px-4 py-3.5 text-left hover:border-muted-foreground/40"
            >
              <div className="flex items-start gap-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-foreground">
                  <Bot className="size-4.5" strokeWidth={1.5} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-[14px] font-medium text-foreground truncate">{a.name}</p>
                    <span className="text-[11px] rounded px-1.5 py-0.5 bg-muted text-muted-foreground">{STATUS_LABEL[a.status]}</span>
                  </div>
                  <p className="truncate text-[12.5px] text-muted-foreground">{a.description || "Aucune description"}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 text-[11.5px] text-muted-foreground">
                <span>{summarizeGraph(a.graph).triggerLabel}</span>
                <span>·</span>
                <span>{stepCountLabel(summarizeGraph(a.graph).stepCount)}</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </PageContainer>
  );
}
