import * as React from "react";
import { CircleAlert, CircleCheck, Globe, Loader2, TriangleAlert } from "lucide-react";
import {
  missingAcks,
  productIdProblem,
  providerKeyProblem,
  providerSheet,
  type OnlineProviderId,
  type ProviderAckId,
} from "@praxia/model-selector/public";
import { cn } from "@/lib/cn";
import { estPhraseLisible, messageUtilisateur } from "@/lib/api/user-message";
import { ACK_COPY, ONLINE_MASKING_NUANCE, providerWarning } from "@/lib/provider-copy";
import { ONLINE_PROVIDER_CHOICES, type OnlineProviderChoice, type ProviderPrice } from "@/lib/online-provider-choices";
import { Badge } from "@/components/ui/badge";
import { CustomModelField } from "@/components/common/CustomModelField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { OnlineProvidersBridge } from "../../../praxia-bridge.d";
import { ONLINE_COPY } from "../onboarding-copy";

export interface OnlineModelOption {
  id: string;
  label: string;
  /** « table » = table datée de Praxia ; « verified » = lu chez le fournisseur ; « unverified » = modèle personnalisé. */
  origin: "table" | "verified" | "unverified";
}

/** Réglage en ligne choisi à l'accueil ; gardé par l'assistant (Précédent ne le perd pas). Jamais la clé. */
export interface OnlineConfig {
  providerId: OnlineProviderId | null;
  /** « …abcd » de la clé enregistrée (mémoire du principal), jamais la clé. */
  keyHint: string | null;
  test: { ok: boolean; text: string } | null;
  acks: ProviderAckId[];
  models: OnlineModelOption[] | null;
  modelsError: string | null;
  modelId: string | null;
  /** Mistral seulement : identifiant saisi, vérifié chez le fournisseur. */
  customModel: { id: string; ok: boolean; text: string } | null;
  /** Infomaniak seulement : identifiant de produit retenu (saisi, ou lu sur le compte). Pas un secret. */
  productId: string | null;
}

export const EMPTY_ONLINE_CONFIG: OnlineConfig = {
  providerId: null,
  keyHint: null,
  test: null,
  acks: [],
  models: null,
  modelsError: null,
  modelId: null,
  customModel: null,
  productId: null,
};

/** Fournisseur prêt : clé acceptée, toutes les cases cochées, modèle choisi. */
export function onlineConfigComplete(c: OnlineConfig): boolean {
  return c.providerId !== null && c.test?.ok === true && missingAcks(c.providerId, c.acks).length === 0 && c.modelId !== null;
}

/** Raison affichée à côté de « Suivant » tant que le fournisseur n'est pas prêt. */
export function onlineConfigBlockedReason(c: OnlineConfig): string {
  if (c.providerId === null) return "Choisissez un fournisseur pour continuer.";
  if (c.test?.ok !== true) return "Testez la connexion pour continuer.";
  if (missingAcks(c.providerId, c.acks).length > 0) return "Cochez les cases d'accord pour continuer.";
  return "Choisissez un modèle pour continuer.";
}

/** Phrase d'un résultat du serveur ou du principal (test de clé, liste des modèles), affichée seulement si lisible. */
function phraseDuResultat(raw: unknown, repli: string): string {
  const phrase = (raw as { message?: unknown } | null)?.message;
  return typeof phrase === "string" && estPhraseLisible(phrase) ? phrase.trim() : repli;
}

/**
 * Fin d'accueil, coffre ouvert : active le fournisseur et le modèle choisis (la clé et les cases sont déjà
 * transmises au serveur). Renvoie `null` si le serveur a accepté, sinon le message réel ; jamais de succès simulé.
 */
export async function applyOnlineSelection(bridge: OnlineProvidersBridge | undefined, c: OnlineConfig): Promise<string | null> {
  if (!bridge) return "Réglage en ligne indisponible : relancez Praxia.";
  if (!onlineConfigComplete(c) || c.providerId === null || c.modelId === null) return onlineConfigBlockedReason(c);
  try {
    // Avant le coffre, la liste et le modèle personnalisé n'existent que dans le principal : le serveur doit les
    // retenir à son tour, sinon il refuse le couple (fournisseur, modèle). Jamais de remplacement silencieux.
    const modelId = c.modelId;
    const origin =
      c.customModel?.ok && c.customModel.id === modelId ? "unverified" : (c.models?.find((m) => m.id === modelId)?.origin ?? "verified");
    if (origin !== "table") {
      const r = modelsBody(
        origin === "unverified"
          ? await bridge.verifyCustomModel({ providerId: c.providerId, modelId })
          : await bridge.refreshModels({ providerId: c.providerId }),
      );
      if (!r.ok) return r.text;
      if (!r.models.some((m) => m.id === modelId)) {
        return `Le modèle « ${modelId} » n'est plus proposé par ${providerSheet(c.providerId).displayName}. Choisissez-en un autre.`;
      }
    }
    await bridge.select({ mode: "online", providerId: c.providerId, modelId, consent: true });
    return null;
  } catch (e) {
    return messageUtilisateur(e, "Réglage refusé.");
  }
}

/** Clés FICTIVES posées par le mode aperçu (`renderer/apercu/`) ; absentes dans l'app. */
interface ApercuCles {
  essai: Record<OnlineProviderId, string>;
  refusee: Record<OnlineProviderId, string>;
}
declare global {
  interface Window {
    __praxiaApercuCles?: ApercuCles;
  }
}

type ModelsBody = { ok: true; models: OnlineModelOption[] } | { ok: false; text: string };

function modelsBody(raw: unknown): ModelsBody {
  const r = raw as { ok?: unknown; models?: unknown } | null;
  if (r?.ok === true && Array.isArray(r.models)) {
    return {
      ok: true,
      models: r.models.flatMap((m: unknown) => {
        const o = m as { id?: unknown; label?: unknown; origin?: unknown };
        // Origine inconnue : traitée comme « lue chez le fournisseur » (relue par le serveur avant d'activer).
        const origin = o.origin === "table" || o.origin === "unverified" ? o.origin : "verified";
        return typeof o.id === "string" ? [{ id: o.id, label: typeof o.label === "string" ? o.label : o.id, origin }] : [];
      }),
    };
  }
  return { ok: false, text: phraseDuResultat(raw, "La liste des modèles n'a pas pu être lue.") };
}

function errorText(e: unknown): string {
  return messageUtilisateur(e, "Opération refusée.");
}

/** Résultat lisible : icône colorée, texte au contraste normal. */
function Result({ ok, message, testId }: { ok: boolean; message: string; testId: string }) {
  const Icon = ok ? CircleCheck : CircleAlert;
  return (
    <p role="status" data-testid={testId} data-ok={ok ? "true" : "false"} className="flex items-start gap-1.5 text-sm text-foreground">
      <Icon className={cn("mt-0.5 size-4 shrink-0", ok ? "text-success" : "text-error")} strokeWidth={1.5} aria-hidden />
      <span>{message}</span>
    </p>
  );
}

export function OnlineProviderPanel({
  bridge,
  value,
  onChange,
}: {
  bridge: OnlineProvidersBridge | undefined;
  value: OnlineConfig;
  onChange: (next: OnlineConfig) => void;
}) {
  const [keyInput, setKeyInput] = React.useState("");
  const [keyError, setKeyError] = React.useState<string | null>(null);
  // Infomaniak : identifiant de produit (entier). Vide : Praxia le lit sur le compte une fois la clé saisie.
  const [productInput, setProductInput] = React.useState(value.productId ?? "");
  const [busy, setBusy] = React.useState<"test" | "custom" | null>(null);
  const [customInput, setCustomInput] = React.useState(value.customModel?.id ?? "");
  // Champ « modèle personnalisé » replié par défaut : il prend la ligne des modèles quand on l'ouvre (hauteur stable).
  const [customOpen, setCustomOpen] = React.useState(false);
  // Dernière valeur connue : les appels asynchrones ne repartent jamais d'un état périmé.
  const latest = React.useRef(value);
  latest.current = value;
  const update = (patch: Partial<OnlineConfig>) => {
    latest.current = { ...latest.current, ...patch };
    onChange(latest.current);
  };
  const [moreOpen, setMoreOpen] = React.useState(false);

  const providerId = value.providerId;
  const sheet = providerId ? providerSheet(providerId) : null;
  const warning = providerId ? providerWarning(providerId) : null;
  const apercu = typeof window !== "undefined" ? window.__praxiaApercuCles : undefined;

  function choose(id: OnlineProviderId | null) {
    if (id === providerId) return;
    setMoreOpen(false);
    setKeyInput("");
    setKeyError(null);
    setProductInput("");
    setCustomInput("");
    setCustomOpen(false);
    latest.current = { ...EMPTY_ONLINE_CONFIG, providerId: id };
    onChange(latest.current);
  }

  async function testConnection() {
    if (!providerId || !bridge) return;
    const key = keyInput.trim();
    if (key === "" && value.keyHint === null) {
      setKeyError("Saisissez votre clé d'API.");
      return;
    }
    const problem = key !== "" ? providerKeyProblem(providerId, key) : null;
    if (problem) {
      setKeyError(problem);
      return;
    }
    // Identifiant de produit (Infomaniak) : même règle que le principal et le serveur, vérifiée avant tout envoi.
    const needsProduct = providerSheet(providerId).productId !== null;
    const product = needsProduct ? productInput.trim() : "";
    const productProblem = product !== "" ? productIdProblem(providerId, product) : null;
    if (productProblem) {
      setKeyError(productProblem);
      return;
    }
    setKeyError(null);
    setBusy("test");
    try {
      if (key !== "") {
        const state = await bridge.setKey({ providerId, apiKey: key, ...(product !== "" ? { productId: product } : {}) });
        // La clé quitte l'écran dès qu'elle est remise au processus principal.
        setKeyInput("");
        update({ keyHint: state.keyHint, ...(needsProduct ? { productId: state.productId ?? null } : {}) });
        if (needsProduct) {
          if (state.productId) setProductInput(state.productId);
          else {
            // Aucun identifiant retenu : saisie manuelle. Plusieurs produits sur le compte : ils sont nommés.
            const found = (state.products ?? []).map((p) => (p.name ? `${p.productId} (${p.name})` : p.productId));
            setKeyError(ONLINE_COPY.productIdAsk(providerSheet(providerId).displayName, found));
            return;
          }
        }
      } else if (needsProduct) {
        if (product === "" && latest.current.productId === null) {
          setKeyError(ONLINE_COPY.productIdAsk(providerSheet(providerId).displayName, []));
          return;
        }
        if (product !== "" && product !== latest.current.productId) {
          // Clé déjà remise au principal : seul l'identifiant change.
          const state = await bridge.setKey({ providerId, productId: product });
          update({ productId: state.productId ?? product });
        }
      }
      const r = await bridge.testKey({ providerId });
      const testText = phraseDuResultat(r, r.ok ? "Connexion réussie." : "La connexion a échoué. Vérifiez la clé, puis réessayez.");
      update({ test: { ok: r.ok, text: testText }, models: null, modelsError: null, modelId: null });
      if (!r.ok) return;
      const m = modelsBody(await bridge.refreshModels({ providerId }));
      if (m.ok) {
        const fallback = providerId === "openrouter" ? (m.models[0]?.id ?? null) : null;
        update({ models: m.models, modelsError: null, modelId: fallback });
      } else update({ models: [], modelsError: m.text });
    } catch (e) {
      update({ test: { ok: false, text: errorText(e) } });
    } finally {
      setBusy(null);
    }
  }

  async function verifyCustom() {
    if (providerId === null || !bridge) return;
    const id = customInput.trim();
    if (id === "") return;
    setBusy("custom");
    try {
      const m = modelsBody(await bridge.verifyCustomModel({ providerId, modelId: id }));
      if (m.ok) {
        update({ customModel: { id, ok: true, text: `Modèle « ${id} » retenu — ${ONLINE_COPY.customModelNote}.` }, modelId: id });
        setCustomOpen(false);
      }
      else update({ customModel: { id, ok: false, text: m.text }, modelId: latest.current.modelId === id ? null : latest.current.modelId });
    } catch (e) {
      update({ customModel: { id, ok: false, text: errorText(e) } });
    } finally {
      setBusy(null);
    }
  }

  function toggleAck(ack: ProviderAckId, checked: boolean) {
    if (!providerId) return;
    const acks = checked ? [...new Set([...value.acks, ack])] : value.acks.filter((a) => a !== ack);
    update({ acks });
    // Cases gardées par le principal jusqu'à l'ouverture du coffre (puis enregistrées chiffrées).
    void bridge?.setAcks({ providerId, acks }).catch(() => {});
  }

  const choice = providerId ? ONLINE_PROVIDER_CHOICES.find((c) => c.providerId === providerId) : undefined;

  if (!providerId || !sheet || !warning || !choice) {
    const available = ONLINE_PROVIDER_CHOICES.filter((c) => c.providerId !== null);
    const soon = ONLINE_PROVIDER_CHOICES.filter((c) => c.providerId === null);
    return (
      <div className="space-y-3" data-testid="online-panel">
        <div className="space-y-2" role="group" aria-label={ONLINE_COPY.providersLabel}>
          <p className="text-sm font-medium">{ONLINE_COPY.providersLabel}</p>
          <ul className="grid grid-cols-2 gap-2">
            {available.map((c) => (
              <li key={c.key} className="min-w-0">
                <button
                  type="button"
                  data-testid={`online-provider-${c.key}`}
                  data-provider-card="available"
                  onClick={() => choose(c.providerId)}
                  className="flex h-[72px] w-full min-w-0 items-start gap-2 rounded-lg border border-input px-3 py-2 text-left text-sm transition-colors hover:bg-muted/30"
                >
                  <PlaceIcon choice={c} />
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="flex h-5 min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium text-foreground">{c.name}</span>
                      {c.recommended ? <SmallBadge>Recommandé</SmallBadge> : null}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground" title={c.location}>
                      {c.location}
                    </span>
                    <PriceLine price={c.price} testId={`online-price-${c.key}`} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground" data-testid="online-prices-note">
            {ONLINE_COPY.pricesNote}{" "}
            <a href={available[0]?.price?.urlTarifs} target="_blank" rel="noreferrer" className="underline underline-offset-2">
              Tarifs Mistral
            </a>
          </p>
        </div>
        <div className="space-y-1.5" role="group" aria-label={ONLINE_COPY.soonLabel}>
          <p className="text-xs text-muted-foreground">{ONLINE_COPY.soonLabel}</p>
          <ul className="grid grid-cols-3 gap-2">
            {soon.map((c) => (
              <li key={c.key} className="min-w-0">
                <button
                  type="button"
                  disabled
                  data-testid={`online-provider-${c.key}`}
                  data-provider-card="soon"
                  aria-label={`${c.name} : non pris en charge, ${c.location}`}
                  className="flex h-11 w-full min-w-0 cursor-not-allowed items-start gap-1.5 rounded-md border border-dashed border-input px-2 py-1 text-left text-xs text-muted-foreground"
                >
                  <PlaceIcon choice={c} small />
                  <span className="min-w-0 flex-1">
                    <span className="flex h-4 min-w-0 items-center gap-1">
                      <span className="truncate text-foreground/80">{c.name}</span>
                      {c.recommended ? <SmallBadge>UE</SmallBadge> : null}
                    </span>
                    <span className="block truncate text-[11px]" title={c.location}>
                      {c.location}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="online-panel">
      <div className="flex min-w-0 items-center gap-2 text-sm" data-testid="online-chosen">
        <PlaceIcon choice={choice} />
        <span className="min-w-0 truncate">
          <span className="font-medium text-foreground">{choice.name}</span>
          <span className="text-muted-foreground"> — {choice.location}</span>
          {/* Prix variable (OpenRouter) : déjà dit par le lieu, détail dans « En savoir plus ». */}
          {choice.price?.priceTier ? <span className="text-muted-foreground"> · {choice.price.priceTier}</span> : null}
        </span>
        <span className="text-muted-foreground" aria-hidden>
          ·
        </span>
        <button
          type="button"
          data-testid="online-change"
          onClick={() => choose(null)}
          className="inline-flex min-h-6 shrink-0 items-center text-sm text-foreground underline underline-offset-2"
        >
          Changer
        </button>
      </div>

      <div data-testid="online-privacy" className="space-y-1.5 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs text-foreground">
        <p className="flex items-start gap-2">
          <TriangleAlert className="mt-px size-3.5 shrink-0 text-warning" strokeWidth={1.5} aria-hidden />
          <span>
            {ONLINE_COPY.sentTo(sheet.displayName)} {ONLINE_MASKING_NUANCE}
          </span>
        </p>
        <p className="pl-5">
          {ONLINE_COPY.professionalSecrecy}{" "}
          <button
            type="button"
            aria-haspopup="dialog"
            data-testid="online-privacy-more-toggle"
            onClick={() => setMoreOpen(true)}
            className="inline-flex min-h-6 items-center underline underline-offset-2"
          >
            En savoir plus
          </button>
        </p>
        {/* Détail dans un panneau latéral : l'écran tient sans défilement. */}
        <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>Données envoyées à {sheet.displayName}</SheetTitle>
              <SheetDescription className="sr-only">Détail de ce qui part chez le fournisseur et des tarifs.</SheetDescription>
            </SheetHeader>
          <div data-testid="online-privacy-more" className="space-y-3 px-5 py-4 text-sm text-muted-foreground">
            <p>{warning.full}</p>
            <p>{choice.recommended ? ONLINE_COPY.euProcessing : ONLINE_COPY.euRecommendation}</p>
            {choice.price ? (
              <p>
                Prix : {choice.price.priceTier ? `${choice.price.priceTier} (${choice.price.basis})` : choice.price.basis} ; tarifs relevés le{" "}
                {frDate(choice.price.relevéLe)} (
                <a href={choice.price.urlTarifs} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  source
                </a>
                ), à revérifier.
              </p>
            ) : null}
          </div>
          </SheetContent>
        </Sheet>
        <div className="space-y-1 pl-5 pt-0.5">
          {warning.ackIds.map((ack) => {
            const copy = ACK_COPY[ack];
            const id = `online-ack-${ack}`;
            return (
              <label key={ack} htmlFor={id} className="flex min-h-6 items-start gap-2 py-0.5">
                <input
                  id={id}
                  type="checkbox"
                  data-testid={id}
                  checked={value.acks.includes(ack)}
                  onChange={(e) => toggleAck(ack, e.currentTarget.checked)}
                  className="mt-px size-3.5 shrink-0 accent-primary"
                />
                <span>
                  {copy.label}
                  {copy.explanation ? <span className="text-muted-foreground"> ({copy.explanation.replace(/\.$/, "")})</span> : null}
                  {copy.link ? (
                    <>
                      {" "}
                      <a href={copy.link} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                        réglages du compte
                      </a>
                    </>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor="online-key" className="text-sm font-medium">
            Clé d&apos;API {sheet.displayName}
            <span aria-hidden className="text-error">
              {" "}*
            </span>
          </label>
          {/* Le principal ouvre la page de la fiche dans le navigateur du système (hôte revérifié, aucune URL d'ici). */}
          <button
            type="button"
            data-testid="online-create-key"
            disabled={!bridge}
            onClick={() => void bridge?.openCreateKey({ providerId }).catch(() => undefined)}
            className="inline-flex min-h-6 shrink-0 items-center text-xs text-foreground underline underline-offset-2"
          >
            Créer une clé
          </button>
        </div>
        {/* La doc n'y mène pas directement : chemin dans la console du fournisseur. */}
        {sheet.createKey.path ? (
          <p className="text-xs text-muted-foreground">
            Dans la console : <span data-testid="online-create-key-path">{sheet.createKey.path}</span>
          </p>
        ) : null}
        <div className="flex items-center gap-2">
          <Input
            id="online-key"
            data-testid="online-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            required
            aria-invalid={keyError ? true : undefined}
            placeholder={value.keyHint ? `Clé enregistrée (${value.keyHint})` : "Collez votre clé"}
            {...(sheet.productId ? { title: ONLINE_COPY.keyProductLookupHint } : {})}
            value={keyInput}
            onChange={(e) => setKeyInput(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void testConnection();
            }}
            className="min-w-0 flex-1"
          />
          {/* Infomaniak : l'identifiant de produit fait partie de l'adresse d'appel. Même ligne que la clé (hauteur stable). */}
          {sheet.productId ? (
            <Input
              id="online-product-id"
              data-testid="online-product-id"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              aria-label={ONLINE_COPY.productIdLabel}
              title={ONLINE_COPY.productIdHint}
              placeholder={ONLINE_COPY.productIdLabel}
              value={productInput}
              onChange={(e) => setProductInput(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void testConnection();
              }}
              className="w-44 shrink-0"
            />
          ) : null}
          <Button type="button" variant="outline" data-testid="online-test" disabled={busy !== null || !bridge} onClick={() => void testConnection()}>
            {busy === "test" ? <Loader2 className="size-4 animate-spin" strokeWidth={1.5} aria-hidden /> : null}
            Tester la connexion
          </Button>
        </div>
        {/* Aperçu seulement ; masqué une fois la clé acceptée pour laisser la place aux modèles. */}
        {apercu && value.test?.ok !== true ? (
          <div data-testid="online-apercu-banner" className="rounded-md border border-info/40 bg-info/10 px-2.5 py-1 text-xs text-foreground">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1">Simulation : aucune clé n&apos;est envoyée.</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 text-xs"
                onClick={() => {
                  setKeyInput(apercu.essai[providerId]);
                  setKeyError(null);
                }}
              >
                Remplir une clé d&apos;essai
              </Button>
            </div>
            <p className="text-[11px] leading-[14px]">
              Clé d&apos;essai : <code className="break-all font-mono">{apercu.essai[providerId]}</code>
            </p>
            <p className="text-[11px] leading-[14px]">
              Clé refusée : <code className="break-all font-mono">{apercu.refusee[providerId]}</code>
            </p>
          </div>
        ) : null}
        {keyError ? <Result ok={false} message={keyError} testId="online-key-error" /> : null}
        {!keyError && value.test ? <Result ok={value.test.ok} message={value.test.text} testId="online-test-result" /> : null}
      </div>

      {value.test?.ok ? (
        <div className="space-y-1.5">
          {customOpen ? (
            <CustomModelField
              idPrefix="online-custom"
              value={customInput}
              onChange={setCustomInput}
              onUse={() => void verifyCustom()}
              onCancel={() => setCustomOpen(false)}
              busy={busy === "custom"}
              disabled={busy !== null}
            />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{ONLINE_COPY.modelLabel}</span>
              <div role="radiogroup" aria-label={ONLINE_COPY.modelLabel} className="flex flex-wrap items-center gap-2">
                {(value.models ?? []).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={value.modelId === m.id}
                    data-testid={`online-model-${m.id}`}
                    onClick={() => update({ modelId: m.id })}
                    className={cn(
                      "h-8 rounded-md border px-2.5 text-xs transition-colors",
                      value.modelId === m.id ? "border-primary bg-muted font-medium" : "border-input hover:bg-muted/30",
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                data-testid="online-custom-open"
                onClick={() => setCustomOpen(true)}
                className="ml-auto h-8 px-1 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                {ONLINE_COPY.customModelLabel}
              </button>
            </div>
          )}
          {value.modelsError ? <Result ok={false} message={value.modelsError} testId="online-models-error" /> : null}
          {value.customModel && (!value.customModel.ok || value.modelId === value.customModel.id) ? (
            <Result ok={value.customModel.ok} message={value.customModel.text} testId="online-custom-result" />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function frDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Drapeau quand le lieu de traitement est établi ; sinon globe (lieu non déterminé ou non vérifié). */
function PlaceIcon({ choice, small = false }: { choice: OnlineProviderChoice; small?: boolean }) {
  return choice.flag ? (
    <span className={cn("shrink-0 leading-5", small ? "text-xs leading-4" : "text-sm")} aria-hidden>
      {choice.flag}
    </span>
  ) : (
    <Globe className={cn("mt-0.5 shrink-0 text-muted-foreground", small ? "size-3.5" : "size-4")} strokeWidth={1.5} aria-hidden />
  );
}

function SmallBadge({ children }: { children: React.ReactNode }) {
  return (
    <Badge variant="outline" className="shrink-0 whitespace-nowrap px-1.5 py-0 text-[11px] font-normal leading-4">
      {children}
    </Badge>
  );
}

/** Ligne réservée (hauteur fixe) : indicateur de prix sur le modèle par défaut, ou « variable selon le modèle ». */
function PriceLine({ price, testId }: { price: ProviderPrice | undefined; testId: string }) {
  return (
    <span className="block h-4 truncate text-xs text-muted-foreground" data-testid={price ? testId : undefined}>
      {price ? (price.priceTier ? `Prix ${price.priceTier} · ${price.basis}` : `Prix ${price.basis}`) : null}
    </span>
  );
}
