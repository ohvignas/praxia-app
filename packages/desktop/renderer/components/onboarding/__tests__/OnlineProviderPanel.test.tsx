import * as React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@testing-library/react";
import {
  applyOnlineSelection,
  EMPTY_ONLINE_CONFIG,
  OnlineProviderPanel,
  onlineConfigBlockedReason,
  onlineConfigComplete,
  type OnlineConfig,
} from "../steps/OnlineProviderPanel";
import { MODEL_COPY } from "../onboarding-copy";
import { configureOnline, makeOnlineBridge, TEST_KEYS } from "./online-test-bridge";
import type { OnlineProvidersBridge } from "../../../praxia-bridge.d";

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

describe("OnlineProviderPanel (accueil, mode En ligne)", () => {
  it("Mistral, Scaleway, OVHcloud, Infomaniak, OpenRouter, OpenAI configurables, dans cet ordre ; Anthropic, Google, Autre « Non pris en charge »", () => {
    render(<Harness bridge={makeOnlineBridge()} />);
    const available = document.querySelectorAll('[data-provider-card="available"]');
    expect(Array.from(available).map((b) => b.getAttribute("data-testid"))).toEqual([
      "online-provider-mistral",
      "online-provider-scaleway",
      "online-provider-ovhcloud",
      "online-provider-infomaniak",
      "online-provider-openrouter",
      "online-provider-openai",
    ]);
    // Rien n'est annoncé « bientôt » (forbidden-copy) : un fait, pas une promesse.
    expect(screen.getByText("Non pris en charge")).not.toBeNull();
    expect(document.body.innerHTML).not.toMatch(/bientôt/i);
    const soon = document.querySelectorAll<HTMLButtonElement>('[data-provider-card="soon"]');
    expect(Array.from(soon).map((b) => b.getAttribute("data-testid"))).toEqual([
      "online-provider-anthropic",
      "online-provider-google",
      "online-provider-other",
    ]);
    for (const b of Array.from(soon)) expect(b.disabled).toBe(true);
    expect(soon[0]?.getAttribute("aria-label")).toMatch(/^Anthropic \(Claude\) : non pris en charge, /);
    // Prix relevé, daté, à revérifier.
    expect(screen.getByTestId("online-prices-note").textContent).toMatch(/25\/11\/2026, à revérifier/);
  });

  it("aucun indicateur de prix sans prix relevé du modèle par défaut (Scaleway, OVHcloud, OpenAI)", () => {
    render(<Harness bridge={makeOnlineBridge()} />);
    expect(screen.queryByTestId("online-price-mistral")).not.toBeNull();
    for (const id of ["scaleway", "ovhcloud", "openai"]) expect(screen.queryByTestId(`online-price-${id}`)).toBeNull();
  });

  it("OpenAI : sans « Recommandé », avec « société américaine, UE non garantie »", () => {
    render(<Harness bridge={makeOnlineBridge()} />);
    const card = screen.getByTestId("online-provider-openai");
    expect(card.textContent).toMatch(/société américaine, UE non garantie/);
    expect(card.textContent).not.toMatch(/Recommandé/);
  });

  it.each(["mistral", "scaleway", "ovhcloud"] as const)(
    "« En savoir plus » %s (UE) : « traite vos données dans l'Union européenne », sans recommandation d'un fournisseur UE",
    (provider) => {
      render(<Harness bridge={makeOnlineBridge()} />);
      fireEvent.click(screen.getByTestId(`online-provider-${provider}`));
      fireEvent.click(screen.getByTestId("online-privacy-more-toggle"));
      const more = screen.getByTestId("online-privacy-more").textContent ?? "";
      expect(more).toContain("Ce fournisseur traite vos données dans l'Union européenne.");
      expect(more).not.toMatch(/Nous recommandons un fournisseur/);
    },
  );

  it.each(["openrouter", "openai"] as const)(
    "« En savoir plus » %s (hors UE garanti) : recommandation d'un fournisseur UE, sans phrase « traite vos données dans l'Union européenne »",
    (provider) => {
      render(<Harness bridge={makeOnlineBridge()} />);
      fireEvent.click(screen.getByTestId(`online-provider-${provider}`));
      fireEvent.click(screen.getByTestId("online-privacy-more-toggle"));
      const more = screen.getByTestId("online-privacy-more").textContent ?? "";
      expect(more).toContain("Nous recommandons un fournisseur hébergé dans l'Union européenne.");
      expect(more).not.toMatch(/Ce fournisseur traite vos données/);
    },
  );

  it("« Créer une clé » : demandé au principal (navigateur du système), jamais un lien ouvert par la page ; chemin de la console affiché", () => {
    const bridge = makeOnlineBridge();
    render(<Harness bridge={bridge} />);
    fireEvent.click(screen.getByTestId("online-provider-scaleway"));
    const link = screen.getByTestId("online-create-key");
    expect(link.tagName).toBe("BUTTON");
    fireEvent.click(link);
    expect(bridge.openCreateKey).toHaveBeenCalledWith({ providerId: "scaleway" });
    expect(screen.getByTestId("online-create-key-path").textContent).toBe("Console Scaleway › IAM › Clés d'API");
  });

  it.each(["scaleway", "ovhcloud", "openai"] as const)("%s : configuration complète avec une clé au bon format", async (provider) => {
    render(<Harness bridge={makeOnlineBridge()} />);
    await configureOnline(provider);
    await waitFor(() => expect(onlineConfigComplete(last)).toBe(true));
    expect(last.providerId).toBe(provider);
  });

  it("encart de confidentialité avant la clé : masquage des noms et sa limite", () => {
    render(<Harness bridge={makeOnlineBridge()} />);
    fireEvent.click(screen.getByTestId("online-provider-mistral"));
    const privacy = screen.getByTestId("online-privacy");
    expect(privacy.textContent).toMatch(/après masquage des noms de personnes\. Les noms de sociétés ne sont pas masqués\./);
    expect(privacy.textContent).toMatch(/ne garantit pas l'absence de toute donnée personnelle/);
    const key = screen.getByTestId("online-key");
    expect(privacy.compareDocumentPosition(key) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // La grille se replie en une ligne « Changer ».
    expect(document.querySelector('[data-provider-card="available"]')).toBeNull();
    expect(within(screen.getByTestId("online-chosen")).getByText("Changer")).not.toBeNull();
  });

  it("réglage incomplet : raisons dans l'ordre, puis complet après clé testée, cases et modèle", async () => {
    render(<Harness bridge={makeOnlineBridge()} />);
    expect(onlineConfigBlockedReason(last)).toBe("Choisissez un fournisseur pour continuer.");
    fireEvent.click(screen.getByTestId("online-provider-openrouter"));
    expect(onlineConfigBlockedReason(last)).toBe("Testez la connexion pour continuer.");
    await configureOnline("openrouter");
    await waitFor(() => expect(onlineConfigComplete(last)).toBe(true));
    expect(last.providerId).toBe("openrouter");
    expect(last.modelId).toBe("qwen/qwen4-35b-a3b");
    expect(JSON.stringify(last)).not.toContain(TEST_KEYS.openrouter);
  });

  it("clé refusée : message du fournisseur, pas de liste de modèles", async () => {
    render(<Harness bridge={makeOnlineBridge()} />);
    fireEvent.click(screen.getByTestId("online-provider-mistral"));
    fireEvent.change(screen.getByTestId("online-key"), { target: { value: "sk-mauvaise-00000000000000" } });
    fireEvent.click(screen.getByTestId("online-test"));
    expect((await screen.findByTestId("online-test-result")).textContent).toMatch(/Clé refusée/);
    expect(screen.queryAllByTestId(/^online-model-/)).toHaveLength(0);
  });

  it("clé de moins de 20 caractères : message de longueur, rien n'est transmis", async () => {
    const bridge = makeOnlineBridge();
    render(<Harness bridge={bridge} />);
    fireEvent.click(screen.getByTestId("online-provider-mistral"));
    fireEvent.change(screen.getByTestId("online-key"), { target: { value: "sk-valide-essai" } });
    fireEvent.click(screen.getByTestId("online-test"));
    expect((await screen.findByTestId("online-key-error")).textContent).toBe("Une clé Mistral AI compte de 20 à 200 caractères.");
    expect(bridge.setKey).not.toHaveBeenCalled();
  });

  it("OpenRouter sans préfixe sk-or- : le message le dit", async () => {
    render(<Harness bridge={makeOnlineBridge()} />);
    fireEvent.click(screen.getByTestId("online-provider-openrouter"));
    fireEvent.change(screen.getByTestId("online-key"), { target: { value: "AbCdEfGhIjKlMnOpQrStUvWxYz012345" } });
    fireEvent.click(screen.getByTestId("online-test"));
    expect((await screen.findByTestId("online-key-error")).textContent).toBe("Une clé OpenRouter commence par « sk-or- ».");
  });

  describe("bandeau de simulation (aperçu seulement)", () => {
    const APERCU = {
      essai: { openrouter: `sk-or-v1-${"0123456789abcdef".repeat(4)}`, mistral: "ApercuEssaiMistral00000000000000" },
      refusee: { openrouter: `sk-or-v1-${"deadbeef".repeat(8)}`, mistral: "ApercuRefuseeMistral000000000000" },
    };
    afterEach(() => {
      delete (window as { __praxiaApercuCles?: unknown }).__praxiaApercuCles;
    });

    it("hors aperçu : aucun bandeau", () => {
      render(<Harness bridge={makeOnlineBridge()} />);
      fireEvent.click(screen.getByTestId("online-provider-openrouter"));
      expect(screen.queryByTestId("online-apercu-banner")).toBeNull();
    });

    it("aperçu : dit qu'aucune clé n'est envoyée, donne la clé d'essai et la clé refusée, et remplit le champ", () => {
      (window as { __praxiaApercuCles?: unknown }).__praxiaApercuCles = APERCU;
      render(<Harness bridge={makeOnlineBridge()} />);
      fireEvent.click(screen.getByTestId("online-provider-openrouter"));
      const banner = screen.getByTestId("online-apercu-banner");
      expect(banner.textContent).toContain("Simulation : aucune clé n'est envoyée.");
      expect(banner.textContent).toContain(APERCU.essai.openrouter);
      expect(banner.textContent).toContain(APERCU.refusee.openrouter);
      fireEvent.click(within(banner).getByRole("button", { name: "Remplir une clé d'essai" }));
      expect((screen.getByTestId("online-key") as HTMLInputElement).value).toBe(APERCU.essai.openrouter);
    });
  });

  it.each(["openrouter", "mistral", "scaleway", "ovhcloud", "openai"] as const)(
    "%s : modèle personnalisé, avec la mention « modèle non vérifié par Praxia »",
    async (providerId) => {
      const bridge = makeOnlineBridge();
      render(<Harness bridge={bridge} />);
      fireEvent.click(screen.getByTestId(`online-provider-${providerId}`));
      fireEvent.change(screen.getByTestId("online-key"), { target: { value: TEST_KEYS[providerId] } });
      fireEvent.click(screen.getByTestId("online-test"));
      await screen.findAllByTestId(/^online-model-/);
      expect(screen.queryByTestId("online-custom-model")).toBeNull();
      fireEvent.click(screen.getByTestId("online-custom-open"));
      expect(screen.getByTestId("online-custom-note").textContent).toBe("modèle non vérifié par Praxia");
      fireEvent.change(screen.getByTestId("online-custom-model"), { target: { value: "vendor/Perso-7B" } });
      fireEvent.click(screen.getByTestId("online-custom-verify"));
      await waitFor(() => expect(last.modelId).toBe("vendor/Perso-7B"));
      expect(bridge.verifyCustomModel).toHaveBeenCalledWith({ providerId, modelId: "vendor/Perso-7B" });
      expect(screen.getByTestId("online-custom-result").textContent).toBe("Modèle « vendor/Perso-7B » retenu — modèle non vérifié par Praxia.");
      // Aucun bouton de la liste n'est coché : le modèle retenu est le modèle personnalisé.
      for (const b of screen.getAllByTestId(/^online-model-/)) expect(b.getAttribute("aria-checked")).toBe("false");
      // Choisir un modèle de la liste remplace le modèle personnalisé ; la ligne « retenu » disparaît.
      fireEvent.click(screen.getAllByTestId(/^online-model-/)[0]!);
      await waitFor(() => expect(screen.queryByTestId("online-custom-result")).toBeNull());
    },
  );

  it("changer de fournisseur referme le champ « modèle personnalisé »", async () => {
    render(<Harness bridge={makeOnlineBridge()} />);
    await configureOnline("openrouter");
    fireEvent.click(screen.getByTestId("online-custom-open"));
    expect(screen.getByTestId("online-custom-model")).toBeTruthy();
    fireEvent.click(screen.getByTestId("online-change"));
    await configureOnline("scaleway");
    expect(screen.queryByTestId("online-custom-model")).toBeNull();
  });

  it("modèle personnalisé refusé (routage automatique) : message, modèle choisi inchangé", async () => {
    render(<Harness bridge={makeOnlineBridge()} />);
    fireEvent.click(screen.getByTestId("online-provider-openrouter"));
    fireEvent.change(screen.getByTestId("online-key"), { target: { value: TEST_KEYS.openrouter } });
    fireEvent.click(screen.getByTestId("online-test"));
    await screen.findAllByTestId(/^online-model-/);
    const before = last.modelId;
    fireEvent.click(screen.getByTestId("online-custom-open"));
    fireEvent.change(screen.getByTestId("online-custom-model"), { target: { value: "openrouter/auto" } });
    fireEvent.click(screen.getByTestId("online-custom-verify"));
    expect((await screen.findByTestId("online-custom-result")).textContent).toMatch(/routage automatique/);
    expect(last.modelId).toBe(before);
  });

  it("mode local : la phrase de confidentialité exacte", () => {
    expect(MODEL_COPY.localSubtitle).toContain(
      "Le modèle tourne sur ce Mac : vos questions et vos pièces ne sont envoyées à aucun fournisseur d'IA.",
    );
  });
});

describe("applyOnlineSelection (fin d'accueil, coffre ouvert)", () => {
  const complete: OnlineConfig = {
    ...EMPTY_ONLINE_CONFIG,
    providerId: "mistral",
    keyHint: "…0000",
    test: { ok: true, text: "ok" },
    acks: ["understood", "mistral_paid_no_training"],
    models: [{ id: "mistral-small-latest", label: "mistral-small-latest", origin: "verified" }],
    modelId: "mistral-small-latest",
  };

  it("appelle select avec le fournisseur et le modèle choisis, jamais la clé", async () => {
    const bridge = makeOnlineBridge();
    expect(await applyOnlineSelection(bridge, complete)).toBeNull();
    expect(bridge.select).toHaveBeenCalledWith({ mode: "online", providerId: "mistral", modelId: "mistral-small-latest", consent: true });
  });

  it("modèle lu chez le fournisseur avant le coffre : la liste est relue par le serveur, puis select", async () => {
    const bridge = makeOnlineBridge();
    expect(await applyOnlineSelection(bridge, complete)).toBeNull();
    expect(bridge.refreshModels).toHaveBeenCalledWith({ providerId: "mistral" });
    expect(vi.mocked(bridge.refreshModels).mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(bridge.select).mock.invocationCallOrder[0]!);
  });

  it("modèle plus proposé par le fournisseur : message, aucun select", async () => {
    const bridge = makeOnlineBridge();
    const gone = { ...complete, models: [{ id: "retire-1", label: "retire-1", origin: "verified" as const }], modelId: "retire-1" };
    expect(await applyOnlineSelection(bridge, gone)).toBe("Le modèle « retire-1 » n'est plus proposé par Mistral AI. Choisissez-en un autre.");
    expect(bridge.select).not.toHaveBeenCalled();
  });

  it("modèle personnalisé : retenu au serveur (non vérifié), puis select", async () => {
    const bridge = makeOnlineBridge();
    const custom = { ...complete, customModel: { id: "vendor/Perso-7B", ok: true, text: "retenu" }, modelId: "vendor/Perso-7B" };
    expect(await applyOnlineSelection(bridge, custom)).toBeNull();
    expect(bridge.verifyCustomModel).toHaveBeenCalledWith({ providerId: "mistral", modelId: "vendor/Perso-7B" });
    expect(bridge.refreshModels).not.toHaveBeenCalled();
    expect(bridge.select).toHaveBeenCalledWith({ mode: "online", providerId: "mistral", modelId: "vendor/Perso-7B", consent: true });
  });

  it("modèle de la table datée : select direct, sans relecture", async () => {
    const bridge = makeOnlineBridge();
    const table = { ...complete, models: [{ id: "mistral-small-latest", label: "mistral-small-latest", origin: "table" as const }] };
    expect(await applyOnlineSelection(bridge, table)).toBeNull();
    expect(bridge.refreshModels).not.toHaveBeenCalled();
    expect(bridge.verifyCustomModel).not.toHaveBeenCalled();
  });

  it("refus du serveur : renvoie le message réel, sans le préfixe IPC", async () => {
    const bridge = makeOnlineBridge();
    vi.mocked(bridge.select).mockRejectedValueOnce(
      new Error("Error invoking remote method 'praxia:online-providers:select': Error: Cochez toutes les cases d'accord."),
    );
    expect(await applyOnlineSelection(bridge, complete)).toBe("Cochez toutes les cases d'accord.");
  });

  it("sans pont : message d'erreur, aucun succès simulé", async () => {
    expect(await applyOnlineSelection(undefined, complete)).toMatch(/indisponible/);
  });

  it("réglage incomplet : la raison, pas d'appel", async () => {
    const bridge = makeOnlineBridge();
    expect(await applyOnlineSelection(bridge, { ...complete, modelId: null })).toBe("Choisissez un modèle pour continuer.");
    expect(bridge.select).not.toHaveBeenCalled();
  });
});
