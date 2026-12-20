import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AgentMode = "concis" | "standard" | "approfondi";

interface ComposerPrefs {
  mode: AgentMode;
  setMode: (m: AgentMode) => void;
}

// Persisté : le mode choisi survit aux conversations ET aux redémarrages.
export const useComposerPrefs = create<ComposerPrefs>()(
  persist(
    (set) => ({
      mode: "standard",
      setMode: (mode) => set({ mode }),
    }),
    { name: "praxia.composer.mode" },
  ),
);

// `/no_think` (interrupteur natif qwen3) coupe la chaîne de raisonnement →
// réponses bien plus rapides. Concis/Standard la coupent ; Approfondi la garde.
export const MODE_INSTRUCTION: Record<AgentMode, string> = {
  concis: "/no_think\nStyle de réponse : CONCIS. Va à l'essentiel, phrases courtes, pas de remplissage.",
  standard: "/no_think\nStyle de réponse : standard.",
  approfondi:
    "Style de réponse : APPROFONDI. Raisonne étape par étape, détaille et justifie avant de conclure.",
};

/**
 * `/no_think` n'est un interrupteur QUE pour les modèles qwen locaux : envoyé à gemma ou à un
 * modèle en ligne, c'est du texte parasite dans le prompt. On le retire pour ces modèles.
 */
export function modeInstructionFor(mode: AgentMode, opts: { online: boolean; localModelId: string | null | undefined }): string {
  const text = MODE_INSTRUCTION[mode];
  const qwenLocal = !opts.online && /^qwen/i.test(opts.localModelId ?? "");
  return qwenLocal ? text : text.replace(/^\/no_think\n/, "");
}

export const MODE_LABEL: Record<AgentMode, string> = {
  concis: "Concis",
  standard: "Standard",
  approfondi: "Approfondi",
};
