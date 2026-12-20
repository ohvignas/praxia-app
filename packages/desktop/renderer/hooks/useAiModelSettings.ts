import { useEffect, useSyncExternalStore } from "react";
import { getAiModelSettings, type AiModelSettingsView } from "@/lib/api/ai-model-settings";
import type { AiModelStatus } from "@/lib/ai-model-copy";
import { isOnlineProviderId, providerSheet } from "@praxia/model-selector/public";

// Réglage partagé (Réglages, tableau de bord, barre latérale, saisie de l'assistant) :
// un seul état en mémoire, mis à jour après chaque enregistrement. Aucune clé ici.
interface State {
  data: AiModelSettingsView | null;
  loading: boolean;
  error: Error | null;
  /**
   * Praxia Premium consenti (licence premium + consentement « cloud souverain »).
   * null = pas encore lu (ou illisible) : rien n'est affirmé tant qu'on ne sait pas.
   */
  premiumActive: boolean | null;
}

let state: State = { data: null, loading: true, error: null, premiumActive: null };
let inflight: Promise<void> | null = null;
// Versions incrémentées à chaque écriture locale (PUT réussi, consentement modifié) : une relecture
// commencée avant ne doit pas remettre l'ancienne valeur par-dessus (course GET/écriture).
let dataVersion = 0;
let premiumVersion = 0;
const listeners = new Set<() => void>();

function emit(next: State): void {
  state = next;
  for (const l of listeners) l();
}

function isView(v: unknown): v is AiModelSettingsView {
  const o = v as Partial<AiModelSettingsView> | null;
  return (
    !!o &&
    (o.mode === "local" || o.mode === "online") &&
    (o.effective === "local" || o.effective === "online") &&
    typeof o.hasKey === "boolean" &&
    Array.isArray(o.models)
  );
}

/** Consentement Premium via le pont natif ; sans pont (dev navigateur) : pas de Premium. */
async function readPremiumActive(): Promise<boolean | null> {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  if (!bridge?.getPremiumLlmState) return false;
  try {
    const s = await bridge.getPremiumLlmState();
    return s.premium && s.consent;
  } catch {
    // Illisible : on garde la dernière valeur connue (null = inconnu, aucune promesse).
    return state.premiumActive;
  }
}

export function refreshAiModelSettings(): Promise<void> {
  if (inflight) return inflight;
  const startData = dataVersion;
  const startPremium = premiumVersion;
  const premium = readPremiumActive();
  // Ce qui a été écrit depuis le début de la lecture fait foi (la lecture est plus ancienne).
  const keepNewer = async (read: Pick<State, "data">): Promise<Pick<State, "data" | "premiumActive">> => {
    const p = await premium;
    return {
      data: dataVersion === startData ? read.data : state.data,
      premiumActive: premiumVersion === startPremium ? p : state.premiumActive,
    };
  };
  inflight = getAiModelSettings()
    .then(async (res) => emit({ ...(await keepNewer({ data: isView(res) ? res : null })), loading: false, error: null }))
    // Échec de relecture : on garde la dernière vue connue (ne pas basculer l'affichage à tort).
    .catch(async (err: unknown) =>
      emit({
        ...(await keepNewer({ data: state.data })),
        loading: false,
        error: err instanceof Error ? err : new Error(String(err)),
      }),
    )
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Après un PUT réussi : la vue renvoyée par le serveur devient l'état partagé. */
export function setAiModelSettingsView(view: AiModelSettingsView): void {
  dataVersion += 1;
  emit({ ...state, data: view, loading: false, error: null });
}

/** Après un changement du consentement Premium (Réglages › Modèle IA) : toutes les surfaces suivent. */
export function setPremiumLlmActive(active: boolean): void {
  premiumVersion += 1;
  emit({ ...state, premiumActive: active });
}

/** Tests uniquement. */
export function resetAiModelSettingsStore(): void {
  state = { data: null, loading: true, error: null, premiumActive: null };
  inflight = null;
}

/**
 * État affiché, par ordre de priorité :
 * - réglage illisible → "unknown" ;
 * - modèle en ligne effectif → "online" (des données partent déjà vers le fournisseur) ;
 * - Premium consenti → "premium" (des traitements partent vers le serveur Praxia) ;
 * - consentement Premium pas encore lu → "unknown" (jamais « local » par défaut) ;
 * - sinon "local".
 */
export function aiModelStatusOf(s: Pick<State, "data" | "premiumActive">): AiModelStatus {
  if (!s.data) return "unknown";
  if (s.data.effective === "online") return "online";
  if (s.premiumActive === null) return "unknown";
  return s.premiumActive ? "premium" : "local";
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface UseAiModelSettingsResult extends Omit<State, "premiumActive"> {
  /** L'assistant utilise un modèle en ligne (réglage actif, ou repli dev). */
  online: boolean;
  /** "unknown" tant que le réglage n'a jamais pu être lu : aucune promesse « local » à l'écran. */
  status: AiModelStatus;
  reload: () => Promise<void>;
  /**
   * Nom (fiche) du fournisseur du moteur en ligne effectif ; null en local, inconnu ou non vérifié.
   * Optionnel pour les fixtures de test ; absent = inconnu (texte sans nom de fournisseur).
   */
  providerName?: string | null;
  /**
   * Premium consenti, gardé À CÔTÉ du statut : en ligne + Premium, « online » l'emporte pour
   * l'assistant, mais des tâches locales partent quand même au serveur Praxia.
   * Optionnel pour les fixtures de test ; absent = inconnu.
   */
  premiumActive?: boolean | null;
}

export function useAiModelSettings(): UseAiModelSettingsResult {
  const snap = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    void refreshAiModelSettings();
  }, []);
  const status = aiModelStatusOf(snap);
  const id = snap.data?.effective === "online" ? snap.data.effectiveProviderId : null;
  const providerName = isOnlineProviderId(id) ? providerSheet(id).displayName : null;
  return { ...snap, online: status === "online", status, reload: refreshAiModelSettings, providerName };
}
