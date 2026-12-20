import { useState } from "react";
import { LienExterne } from "@/components/liens/LienExterne";
import { Check, ExternalLink, Globe, Loader2, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { setAiModelSettingsView, useAiModelSettings } from "@/hooks/useAiModelSettings";
import {
  keepCustomOnlineModel,
  putAiModelSettings,
  testAiModelConnection,
  type AiModelSettingsView,
} from "@/lib/api/ai-model-settings";
import { estPhraseLisible, messageUtilisateur } from "@/lib/api/user-message";
import { CustomModelField } from "@/components/common/CustomModelField";
import { ONLINE_COPY } from "@/components/onboarding/onboarding-copy";
import { StatusBadge } from "@/components/common/StatusBadge";
import {
  DEV_ONLINE_BADGE,
  ONLINE_CONSENT_OUTDATED,
  OPENROUTER_EXPLAINER,
  onlineModelSavedNotice,
  onlineModelStateLine,
} from "@/lib/ai-model-copy";

const TITLE = "Modèle en ligne (OpenRouter)";
const CONSENT_LABEL = "J'ai compris que les questions, les extraits de pièces, les e-mails que je fais résumer, lire ou auxquels je fais répondre, mes notes d'entretien quand l'assistant les consulte et, pour les analyses et la recherche d'échéances dans les pièces, le texte des pièces de l'affaire quittent ce Mac.";

type Notice = { tone: "ok" | "error"; text: string } | null;

function NoticeLine({ notice }: { notice: Notice }) {
  if (!notice) return null;
  const Icon: LucideIcon = notice.tone === "ok" ? Check : TriangleAlert;
  return (
    <p role="status" className="flex items-start gap-2 text-[12.5px] text-foreground">
      <Icon
        className={`mt-0.5 size-4 shrink-0 ${notice.tone === "ok" ? "text-success" : "text-error"}`}
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <span>{notice.text}</span>
    </p>
  );
}

/**
 * Réglages › Modèle IA : mode « modèle en ligne » via OpenRouter, avec la clé du cabinet.
 * Désactivé par défaut ; consentement explicite requis ; la clé n'est jamais affichée ni
 * gardée dans l'état du composant après l'enregistrement (le serveur ne la renvoie pas).
 */
export function OnlineModelSection() {
  const { data, loading, providerName } = useAiModelSettings();
  // null = suivre la valeur du serveur tant que l'avocat n'a pas touché l'interrupteur.
  const [wantOnline, setWantOnline] = useState<boolean | null>(null);
  const [consent, setConsent] = useState<boolean | null>(null);
  const [modelId, setModelId] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  // Modèle personnalisé (lot d3) : mêmes champ et mention que l'accueil ; ids retenus par le serveur dans cette session.
  const [customOpen, setCustomOpen] = useState(false);
  const [customInput, setCustomInput] = useState("");
  const [customBusy, setCustomBusy] = useState(false);
  const [customIds, setCustomIds] = useState<string[]>([]);

  if (loading && !data) return null;
  // Une relecture ratée garde la dernière vue connue : la carte ne disparaît que sans aucune donnée.
  if (!data) {
    return (
      <p className="text-[13px] text-muted-foreground">
        Réglage du modèle en ligne indisponible pour le moment. Rouvrez cette page dans quelques instants.
      </p>
    );
  }

  const enabled = wantOnline ?? data.mode === "online";
  const consented = consent ?? data.consentAt !== null;
  const chosenModel = modelId ?? data.modelId;
  const typedKey = apiKey.trim();
  const showKeyInput = !data.hasKey || replacing;
  const canSave = consented && (data.hasKey || typedKey.length > 0) && !busy;
  // `models` ne liste que les modèles de la fiche : les modèles personnalisés retenus (serveur, ou dans cette session)
  // s'ajoutent, avec la mention « modèle non vérifié par Praxia ».
  function modelOptions(view: AiModelSettingsView) {
    const listed = new Set(view.models.map((m) => m.id));
    const kept = (view.providers?.find((p) => p.providerId === "openrouter")?.models ?? [])
      .filter((m) => m.origin === "unverified")
      .map((m) => m.id);
    const extraIds = [...new Set([...kept, ...customIds])].filter((id) => !listed.has(id));
    return [...view.models, ...extraIds.map((id) => ({ id, label: `${id} (${ONLINE_COPY.customModelNote})` }))];
  }

  // Repli de développement : l'IA effective est en ligne sans que le réglage soit activé.
  const stateLine = onlineModelStateLine(data, providerName);

  async function save(
    body: Parameters<typeof putAiModelSettings>[0],
    okText: (next: AiModelSettingsView) => string,
  ) {
    setBusy(true);
    setNotice(null);
    try {
      const next = await putAiModelSettings(body);
      setAiModelSettingsView(next);
      setApiKey(""); // jamais de secret gardé dans l'état du composant
      setReplacing(false);
      setWantOnline(null);
      setConsent(null);
      setModelId(null);
      setNotice({ tone: "ok", text: okText(next) });
    } catch {
      setNotice({ tone: "error", text: "L'enregistrement a échoué. Vérifiez la clé puis réessayez." });
    } finally {
      setBusy(false);
    }
  }

  function onToggle(next: boolean) {
    setNotice(null);
    if (!next && data?.mode === "online") {
      // Couper le mode en ligne s'applique tout de suite (sens sûr).
      void save({ mode: "local" }, (next) => onlineModelSavedNotice("disabled", next));
      return;
    }
    setWantOnline(next);
  }

  async function keepCustom() {
    const id = customInput.trim();
    if (id === "") return;
    setCustomBusy(true);
    setNotice(null);
    try {
      const res = await keepCustomOnlineModel(id);
      if (res.ok) {
        setCustomIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
        setModelId(id);
        setCustomOpen(false);
        setNotice({ tone: "ok", text: `Modèle « ${id} » retenu — ${ONLINE_COPY.customModelNote}.` });
      } else {
        const repli = "Ce modèle n'a pas été retenu. Vérifiez l'identifiant puis réessayez.";
        setNotice({ tone: "error", text: estPhraseLisible(res.message) ? res.message : repli });
      }
    } catch (e) {
      setNotice({ tone: "error", text: messageUtilisateur(e, "Ce modèle n'a pas été retenu. Réessayez dans un instant.") });
    } finally {
      setCustomBusy(false);
    }
  }

  async function runTest() {
    setTesting(true);
    setNotice(null);
    try {
      const res = await testAiModelConnection("openrouter");
      setNotice({ tone: res.ok ? "ok" : "error", text: res.message });
    } catch {
      setNotice({ tone: "error", text: "Le test a échoué. Enregistrez d'abord votre clé, puis réessayez." });
    } finally {
      setTesting(false);
    }
  }

  return (
    <section className="space-y-4">
      <Card className="overflow-hidden p-0">
        <div className="flex items-start gap-4 px-5 py-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
            <Globe size={15} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="online-model-title" className="text-[14px] font-medium text-foreground">
              {TITLE}
            </h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">
              Utilisez un modèle plus puissant hébergé en ligne, avec votre propre clé OpenRouter.
            </p>
            <p className="mt-1 text-[12.5px] text-muted-foreground">{OPENROUTER_EXPLAINER}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {stateLine ? (
              <StatusBadge tone="warning" icon={Globe}>
                {DEV_ONLINE_BADGE}
              </StatusBadge>
            ) : null}
            <Switch
              checked={enabled}
              disabled={busy}
              onCheckedChange={onToggle}
              aria-label={TITLE}
              {...(stateLine ? { "aria-describedby": "online-model-state" } : {})}
            />
          </div>
        </div>

        {stateLine ? (
          <p
            id="online-model-state"
            role="status"
            className="mx-5 mb-3 rounded-lg border border-border bg-muted px-4 py-3 text-[12.5px] leading-relaxed text-foreground"
          >
            {stateLine}
          </p>
        ) : null}

        <div role="note" className="mx-5 mb-4 flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.5} aria-hidden="true" />
          <p className="text-[12.5px] leading-relaxed text-foreground">
            Quand ce mode est activé, vos questions et les extraits de pièces nécessaires à la réponse sont envoyés à OpenRouter et au fournisseur du modèle. Les analyses d'une affaire (synthèse, forces, enjeux, conclusions) et la recherche d'échéances dans les pièces envoient aussi le texte des pièces de cette affaire. Les e-mails que vous faites résumer, auxquels vous faites répondre ou que vous demandez à l'assistant de lire sont aussi envoyés, de même que les sujets et le contenu des e-mails rattachés à l'affaire, et vos notes d'entretien, lorsque l'assistant les consulte. Vos dossiers, eux, restent stockés sur ce Mac. N'activez ce mode que si votre déontologie et votre client le permettent.
          </p>
        </div>

        {enabled && (
          <div className="space-y-4 border-t border-border px-5 py-4">
            {data.consentOutdated ? (
              <p role="status" className="flex items-start gap-2 text-[12.5px] leading-relaxed text-foreground">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.5} aria-hidden="true" />
                <span>{ONLINE_CONSENT_OUTDATED}</span>
              </p>
            ) : null}
            <label className="flex items-start gap-2 text-[12.5px] text-foreground">
              <input
                type="checkbox"
                checked={consented}
                onChange={(e) => setConsent(e.target.checked)}
                aria-required="true"
                className="mt-0.5 size-3.5 accent-primary"
              />
              <span>{CONSENT_LABEL}</span>
            </label>

            <div className="space-y-2">
              {showKeyInput ? (
                <>
                  <Label htmlFor="openrouter-key" className="text-[12px] text-muted-foreground">
                    Clé API OpenRouter
                  </Label>
                  <Input
                    id="openrouter-key"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="sk-or-…"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    className="max-w-md font-mono"
                  />
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[12.5px] text-foreground">Clé enregistrée ({data.keyHint})</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => setReplacing(true)} disabled={busy}>
                    Remplacer
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void save({ mode: "local", apiKey: null }, (next) => onlineModelSavedNotice("keyRemoved", next))
                    }
                  >
                    Supprimer la clé
                  </Button>
                </div>
              )}
              <LienExterne
                href="https://openrouter.ai/keys"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-6 items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground"
              >
                Créer une clé sur openrouter.ai
                <ExternalLink size={11} strokeWidth={1.5} aria-hidden="true" />
              </LienExterne>
            </div>

            <div className="space-y-2">
              {customOpen ? (
                <CustomModelField
                  idPrefix="settings-custom"
                  value={customInput}
                  onChange={setCustomInput}
                  onUse={() => void keepCustom()}
                  onCancel={() => setCustomOpen(false)}
                  busy={customBusy}
                  disabled={customBusy || busy}
                />
              ) : (
                <>
                  <Label htmlFor="online-model-id" className="text-[12px] text-muted-foreground">
                    Modèle
                  </Label>
                  <div className="flex max-w-md items-center gap-2">
                    <select
                      id="online-model-id"
                      value={chosenModel}
                      onChange={(e) => setModelId(e.target.value)}
                      title={modelOptions(data).find((m) => m.id === chosenModel)?.label}
                      className="flex h-9 w-full min-w-0 truncate rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {modelOptions(data).map((m) => (
                        <option key={m.id} value={m.id} title={m.label}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={() => setCustomOpen(true)}>
                      {ONLINE_COPY.customModelLabel}
                    </Button>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={!canSave}
                onClick={() =>
                  void save(
                    {
                      mode: "online",
                      providerId: "openrouter",
                      modelId: chosenModel,
                      ...(typedKey ? { apiKey: typedKey } : {}),
                      consent: true,
                    },
                    (next) => onlineModelSavedNotice("enabled", next),
                  )
                }
              >
                {busy ? <Loader2 className="size-4 animate-spin" strokeWidth={1.5} aria-hidden="true" /> : null}
                Enregistrer
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!data.hasKey || testing}
                onClick={() => void runTest()}
              >
                {testing ? <Loader2 className="size-4 animate-spin" strokeWidth={1.5} aria-hidden="true" /> : null}
                Tester la connexion
              </Button>
            </div>
          </div>
        )}
      </Card>
      <NoticeLine notice={notice} />
    </section>
  );
}
