// Lot (d1) — clé qui n'a pas pu être effacée ou enregistrée : message avec l'état réel et « Réessayer ».
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OnlineKeyFailures } from "../OnlineKeyFailures";
import { keyFailureText } from "@/lib/online-key-failure-copy";
import type { OnlineProvidersBridge, OnlineProviderFailureView } from "../../../praxia-bridge.d";

function bridgeWith(failures: OnlineProviderFailureView[][]): OnlineProvidersBridge {
  let i = 0;
  return {
    list: vi.fn(async () => ({ ready: true, settings: null, staged: [], failures: failures[Math.min(i++, failures.length - 1)]! })),
    retry: vi.fn(async () => ({ flushed: [], failed: [], errors: [] })),
  } as unknown as OnlineProvidersBridge;
}

describe("texte d'un échec de clé", () => {
  it("effacement : « n'a pas pu être effacée », clé encore présente, jamais « pas de clé »", () => {
    const t = keyFailureText({ providerId: "mistral", kind: "clear", keyPresent: true });
    expect(t).toBe("La clé de Mistral AI n'a pas pu être effacée — clé encore présente.");
    expect(t).not.toMatch(/pas de clé|aucune clé/i);
  });

  it("enregistrement : « n'a pas pu être enregistrée »", () => {
    expect(keyFailureText({ providerId: "scaleway", kind: "save", keyPresent: null })).toBe("La clé de Scaleway n'a pas pu être enregistrée.");
    expect(keyFailureText({ providerId: "openai", kind: "save", keyPresent: true })).toBe(
      "La clé d'OpenAI n'a pas pu être enregistrée — elle n'est pas encore au coffre.",
    );
  });
});

describe("OnlineKeyFailures", () => {
  it("affiche chaque échec avec « Réessayer » ; après un versement réussi, plus rien", async () => {
    const bridge = bridgeWith([[{ providerId: "mistral", kind: "clear", keyPresent: true }], []]);
    render(<OnlineKeyFailures bridge={bridge} />);
    expect(await screen.findByText("La clé de Mistral AI n'a pas pu être effacée — clé encore présente.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    await waitFor(() => expect(bridge.retry).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId("online-key-failure-mistral")).toBeNull());
  });

  it("aucun échec : rien n'est rendu", async () => {
    const bridge = bridgeWith([[]]);
    const { container } = render(<OnlineKeyFailures bridge={bridge} />);
    await waitFor(() => expect(bridge.list).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
