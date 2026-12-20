import { useState } from "react";
import { LienExterne } from "@/components/liens/LienExterne";
import { ShieldCheck, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Section2 } from "@/components/settings/Section2";
import { useWebSearchSettings } from "@/hooks/useWebSearchSettings";
import {
  putWebSearchSettings,
  type WebSearchProvider,
} from "@/lib/api/web-search-settings";
import { messageUtilisateur } from "@/lib/api/user-message";

export function WebSearchSection() {
  const { data, loading, error, reload } = useWebSearchSettings();

  // Local form state. Initialised lazily from `data` once it lands (a separate
  // effect would fight the user's edits, so we seed from data only until the
  // user touches the form — tracked by `touched`).
  const [provider, setProvider] = useState<WebSearchProvider | null>(null);
  const [perplexityKey, setPerplexityKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  if (loading) {
    return <p className="text-sm text-muted-foreground">Chargement…</p>;
  }

  if (error || !data) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-sm text-destructive">Le réglage n'a pas pu être chargé. {messageUtilisateur(error)}</p>
        <Button type="button" size="sm" variant="outline" onClick={reload}>
          Réessayer
        </Button>
      </div>
    );
  }

  // The chosen provider falls back to the stored value until the user picks one.
  const chosen: WebSearchProvider = provider ?? data.provider;

  const handleSave = async () => {
    setSaving(true);
    setNotice(null);
    const trimmed = perplexityKey.trim();
    try {
      // Send the key ONLY when the user (re)typed one — otherwise we'd overwrite
      // the stored key with an empty value. Picking Perplexity without retyping a
      // key is fine when one is already stored.
      await putWebSearchSettings({
        provider: chosen,
        ...(trimmed ? { perplexityKey: trimmed } : {}),
      });
      setPerplexityKey(""); // never keep the secret in component state
      setProvider(null); // re-sync from the reloaded server value
      reload();
      setNotice({ type: "ok", text: "Réglage enregistré." });
    } catch {
      setNotice({ type: "error", text: "Échec de l'enregistrement. Réessayez." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section2
      title="Moteur de recherche web"
      description="Quand l'agent cherche sur le web, choisissez par quel moteur passent ses requêtes."
    >
      <Card className="p-0 overflow-hidden">
        {/* DuckDuckGo */}
        <label className="flex cursor-pointer items-start gap-3 px-5 py-4 border-b border-border">
          <input
            type="radio"
            name="web-search-provider"
            value="duckduckgo"
            checked={chosen === "duckduckgo"}
            onChange={() => setProvider("duckduckgo")}
            className="mt-1 size-4 accent-primary"
          />
          <div className="flex-1 min-w-0">
            <p className="text-[13.5px] font-medium text-foreground">
              DuckDuckGo <span className="text-muted-foreground">(gratuit, par défaut)</span>
            </p>
            <p className="text-[12px] text-muted-foreground mt-0.5 leading-relaxed">
              Aucune clé requise. Gratuit, mais peut être instable selon les périodes.
            </p>
          </div>
        </label>

        {/* Perplexity */}
        <label className="flex cursor-pointer items-start gap-3 px-5 py-4">
          <input
            type="radio"
            name="web-search-provider"
            value="perplexity"
            checked={chosen === "perplexity"}
            onChange={() => setProvider("perplexity")}
            className="mt-1 size-4 accent-primary"
          />
          <div className="flex-1 min-w-0">
            <p className="text-[13.5px] font-medium text-foreground">
              Perplexity <span className="text-muted-foreground">(votre clé)</span>
            </p>
            <p className="text-[12px] text-muted-foreground mt-0.5 leading-relaxed">
              Résultats plus riches, mais nécessite une clé API de votre cabinet.
            </p>

            {chosen === "perplexity" && (
              <div className="mt-3 space-y-2">
                <Label htmlFor="perplexity-key" className="text-[12px] text-muted-foreground">
                  Clé API Perplexity
                </Label>
                <Input
                  id="perplexity-key"
                  type="password"
                  autoComplete="off"
                  placeholder={data.hasPerplexityKey ? "•••••••• (clé enregistrée)" : "pplx-…"}
                  value={perplexityKey}
                  onChange={(e) => setPerplexityKey(e.target.value)}
                  // Stop the surrounding <label> from toggling the radio on click.
                  onClick={(e) => e.stopPropagation()}
                  className="max-w-md font-mono"
                />
                {data.hasPerplexityKey && (
                  <p className="text-[11.5px] text-emerald-600 dark:text-emerald-400">
                    Une clé est déjà enregistrée. Laissez le champ vide pour la conserver, ou saisissez-en
                    une nouvelle pour la remplacer.
                  </p>
                )}
                <LienExterne
                  href="https://www.perplexity.ai/settings/api"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground"
                >
                  Obtenir une clé sur perplexity.ai
                  <ExternalLink size={11} strokeWidth={1.5} />
                </LienExterne>
              </div>
            )}
          </div>
        </label>
      </Card>

      {/* Honest privacy note */}
      <div className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/50 px-4 py-3">
        <ShieldCheck
          size={14}
          strokeWidth={1.5}
          className="text-muted-foreground shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <p className="text-[11.5px] text-muted-foreground leading-relaxed">
          DuckDuckGo est gratuit mais peut être instable. Perplexity donne des résultats plus riches mais
          nécessite une clé. Dans les deux cas, Praxia masque avant l&apos;envoi les e-mails, numéros de téléphone,
          IBAN et numéros d&apos;identification détectés dans la requête. Les noms de personnes ou de sociétés ne
          sont pas détectés et peuvent partir avec la requête.
        </p>
      </div>

      {notice && (
        <p
          role="status"
          className={`rounded-lg border px-4 py-2.5 text-[12.5px] ${
            notice.type === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              : "border-destructive/30 bg-destructive/10 text-destructive"
          }`}
        >
          {notice.text}
        </p>
      )}

      <div className="flex justify-end">
        <Button type="button" size="sm" onClick={() => void handleSave()} disabled={saving}>
          {saving ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>
    </Section2>
  );
}
