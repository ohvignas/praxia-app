import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

// Runtime + Thread + ThreadList stubés : on teste l'assemblage (historique des
// conversations à gauche + chat à droite) et que `jurisdictionId` est passé au
// runtime (scope du RAG juridique).
const runtimeJurisdictions: (string | undefined)[] = [];
vi.mock("@/components/agent/PraxiaAgentRuntime", () => ({
  PraxiaAgentRuntime: ({ jurisdictionId, children }: { jurisdictionId?: string; children: React.ReactNode }) => {
    runtimeJurisdictions.push(jurisdictionId);
    return <div data-testid="runtime">{children}</div>;
  },
}));
vi.mock("@/components/assistant-ui/thread", () => ({
  Thread: () => <div data-testid="thread" />,
}));
vi.mock("@/components/agent/AgentThreadList", () => ({
  AgentThreadList: () => <div data-testid="thread-list" />,
}));
vi.mock("@assistant-ui/react", () => ({
  useAssistantInstructions: () => undefined,
}));
// La liste Ollama inclut l'embed bge-m3 EN TÊTE (le bug : l'ancien header prenait data[0]).
vi.mock("@/hooks/useModels", () => ({
  useModels: () => ({ data: [{ id: "bge-m3:latest" }, { id: "qwen2.5:7b" }], loading: false, error: null }),
}));
// Le modèle CHAT réel vient de storage.info (modelId), PAS du 1er de la liste Ollama.
vi.mock("@/hooks/useStorageInfo", () => ({
  useStorageInfo: () => ({ info: { modelId: "qwen2.5:7b", contextLength: 16000 } }),
}));

const aiModelState = vi.hoisted<{ status: "local" | "online" | "unknown"; contextWindow?: number | undefined }>(() => ({
  status: "local",
}));
vi.mock("@/hooks/useAiModelSettings", () => ({
  useAiModelSettings: () => ({
    data: aiModelState.contextWindow ? { contextWindow: aiModelState.contextWindow } : null,
    loading: false,
    error: null,
    online: aiModelState.status === "online",
    status: aiModelState.status,
    providerName: aiModelState.status === "online" ? "OpenRouter" : null,
    reload: () => Promise.resolve(),
  }),
}));

import { LibraryAssistantTab } from "../LibraryAssistantTab";

afterEach(() => {
  cleanup();
  aiModelState.status = "local";
  aiModelState.contextWindow = undefined;
});

describe("LibraryAssistantTab", () => {
  it("monte l'historique des conversations ET le chat, et passe jurisdictionId au runtime", () => {
    runtimeJurisdictions.length = 0;
    const { getByTestId, getByText, queryByText } = render(<LibraryAssistantTab jurisdictionId="FR" />);

    // Liste des conversations (gauche) + chat (droite) présents.
    expect(getByTestId("thread-list")).toBeTruthy();
    expect(getByTestId("thread")).toBeTruthy();
    // En-tête : Praxia + portée bibliothèque + modèle.
    expect(getByText("Praxia")).toBeTruthy();
    expect(getByText("Bibliothèque juridique")).toBeTruthy();
    // Le badge dit « IA locale » : aucun nom technique de modèle (ni le chat ni bge-m3).
    expect(getByText(/IA locale/)).toBeTruthy();
    expect(queryByText(/qwen2.5:7b/)).toBeNull();
    expect(queryByText(/bge-m3/)).toBeNull();
    // Le runtime a bien reçu la juridiction.
    expect(runtimeJurisdictions.at(-1)).toBe("FR");
  });

  it("modèle en ligne activé : la pastille dit « IA en ligne (OpenRouter) », jamais « IA locale »", () => {
    aiModelState.status = "online";
    const { getByText, queryByText } = render(<LibraryAssistantTab jurisdictionId="FR" />);
    expect(getByText("IA en ligne (OpenRouter)")).toBeTruthy();
    expect(queryByText(/IA locale/)).toBeNull();
    // Le contexte local (16k) n'est jamais affiché en ligne.
    expect(queryByText(/16k|16 k/i)).toBeNull();
  });

  it("modèle en ligne : l'en-tête affiche la taille de contexte du serveur (B1)", () => {
    aiModelState.status = "online";
    aiModelState.contextWindow = 65_536;
    const { getByText, queryByText } = render(<LibraryAssistantTab jurisdictionId="FR" />);
    expect(getByText(/64k contexte/)).toBeTruthy();
    expect(queryByText(/16k contexte/)).toBeNull();
  });
});
