import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { OnlineContextSetting } from "../OnlineContextSetting";
import { resetAiModelSettingsStore } from "@/hooks/useAiModelSettings";
import type { AiModelSettingsView } from "@/lib/api/ai-model-settings";

function view(over: Partial<AiModelSettingsView> = {}): AiModelSettingsView {
  return {
    mode: "online",
    modelId: "qwen/qwen4-35b-a3b",
    models: [],
    hasKey: true,
    keyHint: "…abcd",
    consentAt: "2026-11-14T10:00:00.000Z",
    effective: "online",
    contextWindow: 1_048_576,
    contextWindowMax: 1_048_576,
    contextLimit: null,
    ...over,
  };
}

function stubBackend(initial: AiModelSettingsView, putStatus = 200) {
  let current = initial;
  const puts: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        const body = JSON.parse(init.body as string) as { contextLimit: number | null };
        puts.push(body);
        if (putStatus !== 200) return Promise.resolve(new Response("{}", { status: putStatus }));
        current = { ...current, contextLimit: body.contextLimit };
      }
      return Promise.resolve(new Response(JSON.stringify(current)));
    }),
  );
  return puts;
}

const select = () => screen.findByLabelText<HTMLSelectElement>("Contexte du modèle en ligne");
const labels = (s: HTMLSelectElement) => [...s.options].map((o) => o.textContent);

beforeEach(() => resetAiModelSettingsStore());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("OnlineContextSetting", () => {
  it("Auto par défaut, avec la fenêtre du modèle ; seulement des choix plus petits", async () => {
    stubBackend(view({ contextWindow: 262_144, contextWindowMax: 262_144 }));
    render(<OnlineContextSetting />);
    const s = await select();
    expect(s.value).toBe("auto");
    expect(labels(s)).toEqual(["Auto (256k jetons)", "16k jetons", "32k jetons", "64k jetons", "128k jetons"]);
  });

  it("choisir une valeur puis revenir à Auto : null envoyé, jamais un nombre figé", async () => {
    const puts = stubBackend(view());
    render(<OnlineContextSetting />);
    fireEvent.change(await select(), { target: { value: "65536" } });
    await waitFor(async () => expect((await select()).value).toBe("65536"));
    await waitFor(async () => expect((await select()).disabled).toBe(false));
    fireEvent.change(await select(), { target: { value: "auto" } });
    await waitFor(async () => expect((await select()).value).toBe("auto"));
    expect(puts).toEqual([
      { mode: "online", contextLimit: 65_536 },
      { mode: "online", contextLimit: null },
    ]);
  });

  it("valeur choisie plus grande que la fenêtre : gardée et expliquée", async () => {
    stubBackend(view({ contextLimit: 524_288, contextWindow: 262_144, contextWindowMax: 262_144 }));
    render(<OnlineContextSetting />);
    expect((await select()).value).toBe("524288");
    expect(screen.getByRole("status").textContent).toContain("au plus 256k jetons");
  });

  it("taille inconnue : dite clairement, avec la valeur prudente", async () => {
    stubBackend(view({ contextWindow: 65_536, contextWindowMax: null }));
    render(<OnlineContextSetting />);
    expect(labels(await select())[0]).toBe("Auto (taille inconnue)");
    expect(screen.getByRole("status").textContent).toContain("64k jetons par prudence");
  });

  it("échec d'enregistrement : message, choix précédent gardé", async () => {
    stubBackend(view(), 500);
    render(<OnlineContextSetting />);
    fireEvent.change(await select(), { target: { value: "65536" } });
    expect((await screen.findByRole("alert")).textContent).toContain("Réessayez");
    expect((await select()).value).toBe("auto");
  });

  it("masqué en local", async () => {
    stubBackend(view({ mode: "local", effective: "local" }));
    const { container } = render(<OnlineContextSetting />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
