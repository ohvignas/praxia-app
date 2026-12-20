// Infomaniak à l'accueil : carte, texte, champ « Identifiant de produit » (seul fournisseur à en avoir un).
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ONLINE_PROVIDER_CHOICES } from "../../../lib/online-provider-choices";
import { providerWarning, WARNING_TEXTS } from "../../../lib/provider-copy";
import type { OnlineProvidersBridge } from "../../../praxia-bridge.d";
import { EMPTY_ONLINE_CONFIG, OnlineProviderPanel, type OnlineConfig } from "../steps/OnlineProviderPanel";
import { makeOnlineBridge, TEST_KEYS } from "./online-test-bridge";

let last: OnlineConfig = EMPTY_ONLINE_CONFIG;
function Harness({ bridge }: { bridge: OnlineProvidersBridge }) {
  const [value, setValue] = React.useState<OnlineConfig>(EMPTY_ONLINE_CONFIG);
  last = value;
  return <OnlineProviderPanel bridge={bridge} value={value} onChange={setValue} />;
}

afterEach(() => {
  cleanup();
  last = EMPTY_ONLINE_CONFIG;
});

const open = (bridge = makeOnlineBridge()) => {
  render(<Harness bridge={bridge} />);
  fireEvent.click(screen.getByTestId("online-provider-infomaniak"));
  return bridge;
};
const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });

describe("Infomaniak : carte et texte", () => {
  it("carte après OVHcloud : drapeau suisse AVEC le texte « hébergement en Suisse », sans « Recommandé »", () => {
    const keys = ONLINE_PROVIDER_CHOICES.map((c) => c.key);
    expect(keys.indexOf("infomaniak")).toBe(keys.indexOf("ovhcloud") + 1);
    const choice = ONLINE_PROVIDER_CHOICES.find((c) => c.key === "infomaniak")!;
    expect(choice).toMatchObject({ name: "Infomaniak", flag: "\u{1F1E8}\u{1F1ED}", location: "hébergement en Suisse", recommended: false, providerId: "infomaniak" });
    render(<Harness bridge={makeOnlineBridge()} />);
    const card = screen.getByTestId("online-provider-infomaniak");
    expect(card.getAttribute("data-provider-card")).toBe("available");
    expect(card.textContent).toMatch(/hébergement en Suisse/);
    expect(card.textContent).not.toMatch(/Recommandé/);
  });

  it("avertissement : des faits (société, lieu, conservation « selon ses conditions », sous-traitants non publiés)", () => {
    expect(WARNING_TEXTS["warning.infomaniak"]).toMatch(
      /, vers Infomaniak \(Suisse\), qui les traite en Suisse\. Selon ses conditions, Infomaniak ne conserve pas vos requêtes et ne les utilise pas pour entraîner ses modèles\. Infomaniak ne publie pas la liste de ses sous-traitants\. Vos dossiers restent sur ce Mac\.$/,
    );
    const w = providerWarning("infomaniak");
    expect(w.short).toMatch(/vers Infomaniak \(Suisse\), qui les traite en Suisse\.$/);
    expect(w.ackIds).toEqual(["understood"]);
  });

  it("« En savoir plus » : hors UE, donc ni « traite vos données dans l'Union européenne » ni silence sur le pays", () => {
    open();
    fireEvent.click(screen.getByTestId("online-privacy-more-toggle"));
    const more = screen.getByTestId("online-privacy-more").textContent ?? "";
    expect(more).not.toMatch(/traite vos données dans l'Union européenne/);
    expect(more).toMatch(/Suisse/);
  });
});

describe("Infomaniak : champ « Identifiant de produit »", () => {
  it("présent pour Infomaniak seulement, avec son libellé et l'aide « Manager Infomaniak, rubrique API »", () => {
    open();
    const field = screen.getByTestId("online-product-id") as HTMLInputElement;
    expect(field.getAttribute("aria-label") ?? screen.getByLabelText(/Identifiant de produit/)).toBeTruthy();
    expect(field.getAttribute("inputmode")).toBe("numeric");
    expect(screen.getByTestId("online-create-key-path").textContent).toBe("Manager Infomaniak, rubrique API");
    cleanup();
    for (const other of ["mistral", "scaleway", "ovhcloud", "openrouter", "openai"]) {
      render(<Harness bridge={makeOnlineBridge()} />);
      fireEvent.click(screen.getByTestId(`online-provider-${other}`));
      expect(screen.queryByTestId("online-product-id"), other).toBeNull();
      cleanup();
    }
  });

  it("aide du champ clé : « Tester la connexion » lit aussi la liste des produits Infomaniak avec cette clé (Infomaniak seulement)", () => {
    open();
    const help = (screen.getByTestId("online-key") as HTMLInputElement).getAttribute("title") ?? "";
    expect(help).toMatch(/« Tester la connexion »/);
    expect(help).toMatch(/liste de vos produits Infomaniak/);
    expect(help).toMatch(/avec cette clé/);
    expect((screen.getByTestId("online-product-id") as HTMLInputElement).getAttribute("title")).toMatch(/« Tester la connexion »/);
    cleanup();
    render(<Harness bridge={makeOnlineBridge()} />);
    fireEvent.click(screen.getByTestId("online-provider-mistral"));
    expect(screen.getByTestId("online-key").getAttribute("title")).toBeNull();
  });

  it("« Tester la connexion » envoie providerId, la clé et l'identifiant saisi, puis teste et liste les modèles", async () => {
    const bridge = open();
    type("online-key", TEST_KEYS.infomaniak);
    type("online-product-id", "66437");
    fireEvent.click(screen.getByTestId("online-test"));
    await waitFor(() => expect(screen.getByTestId("online-test-result").getAttribute("data-ok")).toBe("true"));
    expect(bridge.setKey).toHaveBeenCalledWith({ providerId: "infomaniak", apiKey: TEST_KEYS.infomaniak, productId: "66437" });
    expect(bridge.testKey).toHaveBeenCalledWith({ providerId: "infomaniak" });
    expect(bridge.refreshModels).toHaveBeenCalledWith({ providerId: "infomaniak" });
    expect(last.productId).toBe("66437");
    // La clé quitte l'écran ; l'identifiant (pas un secret) reste affiché.
    expect((screen.getByTestId("online-key") as HTMLInputElement).value).toBe("");
    expect((screen.getByTestId("online-product-id") as HTMLInputElement).value).toBe("66437");
  });

  it.each(["1/../x", "1?x=", "1#", "0", "012", "-1", "1.5", "abc", "1".repeat(13)])(
    "identifiant invalide (%s) : refusé à l'écran, rien n'est envoyé",
    async (bad) => {
      const bridge = open();
      type("online-key", TEST_KEYS.infomaniak);
      type("online-product-id", bad);
      fireEvent.click(screen.getByTestId("online-test"));
      expect((await screen.findByTestId("online-key-error")).textContent).toMatch(/identifiant de produit/i);
      expect(bridge.setKey).not.toHaveBeenCalled();
      expect(bridge.testKey).not.toHaveBeenCalled();
    },
  );

  it("champ laissé vide : l'identifiant lu sur le compte (un seul produit) est retenu et affiché", async () => {
    const bridge = open();
    type("online-key", TEST_KEYS.infomaniak);
    fireEvent.click(screen.getByTestId("online-test"));
    await waitFor(() => expect(screen.getByTestId("online-test-result").getAttribute("data-ok")).toBe("true"));
    expect(bridge.setKey).toHaveBeenCalledWith({ providerId: "infomaniak", apiKey: TEST_KEYS.infomaniak });
    expect((screen.getByTestId("online-product-id") as HTMLInputElement).value).toBe("88353");
    expect(last.productId).toBe("88353");
  });

  it("champ vide et aucun identifiant trouvé : saisie manuelle demandée, aucun test lancé ; plusieurs produits : ils sont nommés", async () => {
    const bridge = makeOnlineBridge();
    (bridge.setKey as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ providerId: "infomaniak", hasKey: true, keyHint: "…wxyz", staged: true, productId: null, products: [] });
    open(bridge);
    type("online-key", TEST_KEYS.infomaniak);
    fireEvent.click(screen.getByTestId("online-test"));
    expect((await screen.findByTestId("online-key-error")).textContent).toMatch(/Saisissez l'identifiant de produit Infomaniak/);
    expect(bridge.testKey).not.toHaveBeenCalled();
    (bridge.setKey as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      providerId: "infomaniak",
      hasKey: true,
      keyHint: "…wxyz",
      staged: true,
      productId: null,
      products: [
        { productId: "88353", name: "Cabinet A", account: null },
        { productId: "66437", name: null, account: null },
      ],
    });
    type("online-key", TEST_KEYS.infomaniak);
    fireEvent.click(screen.getByTestId("online-test"));
    await waitFor(() => expect(screen.getByTestId("online-key-error").textContent).toMatch(/88353 \(Cabinet A\), 66437/));
    expect(bridge.testKey).not.toHaveBeenCalled();
  });

  it("clé déjà enregistrée, identifiant corrigé : envoyé seul, sans ressaisir la clé", async () => {
    const bridge = open();
    type("online-key", TEST_KEYS.infomaniak);
    type("online-product-id", "66437");
    fireEvent.click(screen.getByTestId("online-test"));
    await waitFor(() => expect(bridge.testKey).toHaveBeenCalledTimes(1));
    type("online-product-id", "88353");
    fireEvent.click(screen.getByTestId("online-test"));
    await waitFor(() => expect(bridge.testKey).toHaveBeenCalledTimes(2));
    expect(bridge.setKey).toHaveBeenLastCalledWith({ providerId: "infomaniak", productId: "88353" });
  });
});
