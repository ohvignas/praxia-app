import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { setAiModelSettingsView, useAiModelSettings } from "@/hooks/useAiModelSettings";
import { putAiModelSettings } from "@/lib/api/ai-model-settings";
import { formatCtxK } from "@/lib/context-length-stops";

const AUTO = "auto";
/** Choix proposés : seuls ceux plus petits que la fenêtre du modèle sont affichés. */
const CHOICES = [16_384, 32_768, 65_536, 131_072, 262_144, 524_288];

/**
 * Réglages › Modèle IA : contexte du modèle en ligne, quel que soit le fournisseur. Auto (défaut) = toute la fenêtre
 * du modèle, recalculée par le serveur quand le modèle change ; sinon une valeur plus petite. Appliqué tout de suite.
 */
export function OnlineContextSetting() {
  const { data } = useAiModelSettings();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // `contextLimit` absent : serveur antérieur au réglage.
  if (!data || data.mode !== "online" || data.effective !== "online" || data.contextLimit === undefined) return null;

  const { contextLimit, contextWindow } = data;
  const max = data.contextWindowMax ?? null;
  const choices = CHOICES.filter((c) => max === null || c < max);
  // Valeur enregistrée hors des choix (autre modèle, valeur libre) : affichée telle quelle, jamais remplacée en silence.
  if (contextLimit !== null && !choices.includes(contextLimit)) choices.push(contextLimit);
  choices.sort((a, b) => a - b);

  async function change(value: string) {
    setBusy(true);
    setFailed(false);
    try {
      setAiModelSettingsView(await putAiModelSettings({ mode: "online", contextLimit: value === AUTO ? null : Number(value) }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-2 px-5 py-4">
      <Label htmlFor="online-context" className="text-[14px] font-medium text-foreground">
        Contexte du modèle en ligne
      </Label>
      <p id="online-context-help" className="text-[12.5px] text-muted-foreground">
        Combien de texte l&apos;IA peut lire à la fois. Auto utilise tout ce que le modèle accepte. Une valeur plus petite
        limite le coût et l&apos;attente.
      </p>
      <select
        id="online-context"
        aria-describedby="online-context-help"
        value={contextLimit === null ? AUTO : String(contextLimit)}
        disabled={busy}
        onChange={(e) => void change(e.target.value)}
        className="flex h-9 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value={AUTO}>{max === null ? "Auto (taille inconnue)" : `Auto (${formatCtxK(max)} jetons)`}</option>
        {choices.map((c) => (
          <option key={c} value={c}>
            {formatCtxK(c)} jetons
          </option>
        ))}
      </select>
      {max === null ? (
        <p role="status" className="text-[12.5px] text-foreground">
          Taille inconnue : le fournisseur ne l&apos;indique pas pour ce modèle.
          {contextLimit === null && contextWindow ? ` Praxia utilise ${formatCtxK(contextWindow)} jetons par prudence.` : null}
        </p>
      ) : contextLimit !== null && contextLimit > max ? (
        <p role="status" className="text-[12.5px] text-foreground">
          Ce modèle accepte au plus {formatCtxK(max)} jetons : c&apos;est cette valeur qui s&apos;applique.
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="text-[12.5px] text-error">
          Le réglage n&apos;a pas été enregistré. Réessayez.
        </p>
      ) : null}
    </Card>
  );
}
