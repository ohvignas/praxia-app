// Vérification du modèle de chat au démarrage.
// Un avocat qui a choisi le modèle en ligne (OpenRouter) ne doit jamais voir
// ~4 Go téléchargés en arrière-plan : on ne retélécharge le modèle local que
// si le moteur EFFECTIF est bien local. Mode inconnu (réglages illisibles) :
// on s'abstient aussi ; le modèle reste installable depuis Réglages › Modèle IA.

export type EffectiveChatMode = "local" | "online";

export type ChatModelBootResult =
  | "installed"
  | "skipped-no-choice"
  | "skipped-env"
  | "skipped-online"
  | "skipped-unknown";

export async function ensureChatModelAtBoot(input: {
  env: NodeJS.ProcessEnv;
  /** Modèle persisté (chat-model.json) ; null = onboarding pas encore fait. */
  selectedModelId: string | null;
  fetchEffectiveMode: () => Promise<EffectiveChatMode>;
  install: (modelId: string) => Promise<unknown>;
}): Promise<ChatModelBootResult> {
  // Aucun choix persisté : c'est le wizard d'onboarding qui installe le modèle choisi.
  if (input.selectedModelId === null) return "skipped-no-choice";
  // Garde-fou d'essai : aucun pull de modèle de chat au boot.
  if (input.env.PRAXIA_SKIP_CHAT_MODEL_PULL?.trim() === "1") return "skipped-env";
  let mode: EffectiveChatMode;
  try {
    mode = await input.fetchEffectiveMode();
  } catch {
    return "skipped-unknown";
  }
  if (mode === "online") return "skipped-online";
  await input.install(input.selectedModelId);
  return "installed";
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** Moteur de conversation EFFECTIF lu auprès du backend local (le main ne lit jamais la clé). */
export async function fetchEffectiveChatMode(input: {
  port: number;
  bridgeToken: string;
  fetchFn?: FetchFn;
}): Promise<EffectiveChatMode> {
  const fetchFn = input.fetchFn ?? fetch;
  const res = await fetchFn(`http://127.0.0.1:${input.port}/v1/settings/ai-model`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${input.bridgeToken}` },
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`réglages IA: HTTP ${res.status}`);
  const body = (await res.json()) as { effective?: unknown };
  if (body.effective === "online" || body.effective === "local") return body.effective;
  throw new Error("réglages IA: champ effective absent");
}
