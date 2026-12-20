import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { OnlineModelSection } from "../OnlineModelSection";
import { resetAiModelSettingsStore } from "@/hooks/useAiModelSettings";
import type { AiModelSettingsView } from "@/lib/api/ai-model-settings";

const FAKE_KEY = "sk-or-v1-FAKEFAKEFAKEFAKE0000abcd";
const NEW_CONSENT = "J'ai compris que les questions, les extraits de pièces, les e-mails que je fais résumer, lire ou auxquels je fais répondre, mes notes d'entretien quand l'assistant les consulte et, pour les analyses et la recherche d'échéances dans les pièces, le texte des pièces de l'affaire quittent ce Mac.";

const MODELS = [
  { id: "qwen/qwen3.8-27b", label: "Qwen3.8 27B (recommandé)" },
  { id: "qwen/qwen3.8-flash", label: "Qwen3.8 Flash (plus rapide)" },
];

function view(over: Partial<AiModelSettingsView> = {}): AiModelSettingsView {
  return {
    mode: "local",
    modelId: "qwen/qwen3.8-27b",
    models: MODELS,
    hasKey: false,
    keyHint: null,
    consentAt: null,
    effective: "local",
    ...over,
  };
}

/** Faux backend : GET renvoie `current`, PUT applique le corps et renvoie la nouvelle vue. */
function stubBackend(initial: AiModelSettingsView) {
  let current = initial;
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : undefined;
      calls.push({ url, method, body });
      if (url.endsWith("/v1/settings/ai-model/models") && body) {
        // Même règle que le serveur (acceptCustomModel) : refus d'un identifiant mal formé, sinon retenu « unverified ».
        const id = typeof body.customModelId === "string" ? body.customModelId.trim() : "";
        const res = /^[A-Za-z0-9][A-Za-z0-9._:/+-]*$/.test(id)
          ? { ok: true, models: [{ id, label: id, contextTokens: null, priceTier: null, origin: "unverified" }] }
          : { ok: false, reason: "forbidden", message: "Modèle refusé : identifiant invalide, recherche web ou routage automatique." };
        return Promise.resolve(new Response(JSON.stringify(res)));
      }
      if (url.endsWith("/v1/settings/ai-model/test")) {
        return Promise.resolve(new Response(JSON.stringify({ ok: true, message: "Connexion réussie." })));
      }
      if (method === "PUT" && body) {
        const hasKey = body.apiKey === null ? false : typeof body.apiKey === "string" ? true : current.hasKey;
        current = {
          ...current,
          mode: body.mode as AiModelSettingsView["mode"],
          modelId: (body.modelId as string | undefined) ?? current.modelId,
          hasKey,
          keyHint: hasKey ? "…abcd" : null,
          consentAt: body.consent === true ? "2026-11-14T10:00:00.000Z" : current.consentAt,
          effective: body.mode === "online" ? "online" : "local",
        };
      }
      return Promise.resolve(new Response(JSON.stringify(current)));
    }),
  );
  return { calls };
}

beforeEach(() => resetAiModelSettingsStore());
afterEach(() => cleanup());

describe("OnlineModelSection — Modèle en ligne (OpenRouter)", () => {
  it("carte titrée, description et avertissement exacts ; désactivée par défaut", async () => {
    stubBackend(view());
    render(<OnlineModelSection />);
    expect(await screen.findByText("Modèle en ligne (OpenRouter)")).toBeTruthy();
    expect(
      screen.getByText("Utilisez un modèle plus puissant hébergé en ligne, avec votre propre clé OpenRouter."),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Quand ce mode est activé, vos questions et les extraits de pièces nécessaires à la réponse sont envoyés à OpenRouter et au fournisseur du modèle. Les analyses d'une affaire (synthèse, forces, enjeux, conclusions) et la recherche d'échéances dans les pièces envoient aussi le texte des pièces de cette affaire. Les e-mails que vous faites résumer, auxquels vous faites répondre ou que vous demandez à l'assistant de lire sont aussi envoyés, de même que les sujets et le contenu des e-mails rattachés à l'affaire, et vos notes d'entretien, lorsque l'assistant les consulte. Vos dossiers, eux, restent stockés sur ce Mac. N'activez ce mode que si votre déontologie et votre client le permettent.",
      ),
    ).toBeTruthy();
    const sw = screen.getByRole("switch", { name: "Modèle en ligne (OpenRouter)" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByLabelText("Clé API OpenRouter")).toBeNull();
  });

  it("I-1 : consentement d'un texte antérieur → case décochée, accord redemandé avec le nouveau texte", async () => {
    const { calls } = stubBackend(
      view({ mode: "online", effective: "local", hasKey: true, keyHint: "…abcd", consentAt: null, consentOutdated: true }),
    );
    render(<OnlineModelSection />);
    expect(
      await screen.findByText(
        "Le texte du consentement a changé : il couvre désormais vos notes d'entretien et la recherche d'échéances dans les pièces. Relisez-le et cochez la case pour réactiver le modèle en ligne. En attendant, l'assistant utilise l'IA de ce Mac.",
      ),
    ).toBeTruthy();
    const box = screen.getByLabelText<HTMLInputElement>(NEW_CONSENT);
    expect(box.checked).toBe(false);
    const save = screen.getByRole("button", { name: "Enregistrer" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(box);
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({ mode: "online", consent: true });
  });

  it("le consentement nomme les sujets d'e-mails", async () => {
    stubBackend(view());
    render(<OnlineModelSection />);
    await screen.findByText("Modèle en ligne (OpenRouter)");
    expect(
      screen.getByText(/les sujets et le contenu des e-mails rattachés à l'affaire/),
    ).toBeTruthy();
  });

  it("consentement obligatoire : impossible d'enregistrer sans cocher la case", async () => {
    const { calls } = stubBackend(view());
    render(<OnlineModelSection />);
    fireEvent.click(await screen.findByRole("switch", { name: "Modèle en ligne (OpenRouter)" }));
    const keyInput = screen.getByLabelText("Clé API OpenRouter");
    fireEvent.change(keyInput, { target: { value: FAKE_KEY } });
    const save = screen.getByRole("button", { name: "Enregistrer" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("J'ai compris que les questions, les extraits de pièces, les e-mails que je fais résumer, lire ou auxquels je fais répondre, mes notes d'entretien quand l'assistant les consulte et, pour les analyses et la recherche d'échéances dans les pièces, le texte des pièces de l'affaire quittent ce Mac."));
    expect((save as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toEqual({ mode: "online", providerId: "openrouter", modelId: "qwen/qwen3.8-27b", apiKey: FAKE_KEY, consent: true });
  });

  it("« Enregistrer » désigne toujours OpenRouter (providerId), même si l'accueil a activé un autre fournisseur", async () => {
    const { calls } = stubBackend(
      view({
        mode: "online",
        effective: "online",
        effectiveProviderId: "mistral",
        hasKey: true,
        keyHint: "…abcd",
        consentAt: "2026-11-14T10:00:00.000Z",
      }),
    );
    render(<OnlineModelSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({ mode: "online", providerId: "openrouter" });
  });

  it("« Tester la connexion » désigne toujours OpenRouter (providerId), même si l'accueil a activé un autre fournisseur", async () => {
    const { calls } = stubBackend(
      view({
        mode: "online",
        effective: "online",
        effectiveProviderId: "mistral",
        hasKey: true,
        keyHint: "…abcd",
        consentAt: "2026-11-14T10:00:00.000Z",
      }),
    );
    render(<OnlineModelSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Tester la connexion" }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/v1/settings/ai-model/test"))).toBe(true));
    expect(calls.find((c) => c.url.endsWith("/v1/settings/ai-model/test"))?.body).toEqual({ providerId: "openrouter" });
  });

  it("le lien « Créer une clé sur openrouter.ai » est une cible d'au moins 24 px de haut (min-h-6)", async () => {
    stubBackend(view({ mode: "online", effective: "online", consentAt: "2026-11-14T10:00:00.000Z" }));
    render(<OnlineModelSection />);
    const lien = await screen.findByRole("link", { name: /Créer une clé sur openrouter\.ai/ });
    expect(lien.className.split(/\s+/)).toContain("min-h-6");
  });

  it("champ clé : mot de passe, sans saisie automatique, jamais pré-rempli ; vidé après enregistrement", async () => {
    stubBackend(view());
    render(<OnlineModelSection />);
    fireEvent.click(await screen.findByRole("switch", { name: "Modèle en ligne (OpenRouter)" }));
    const keyInput = screen.getByLabelText<HTMLInputElement>("Clé API OpenRouter");
    expect(keyInput.type).toBe("password");
    expect(keyInput.getAttribute("autocomplete")).toBe("off");
    expect(keyInput.value).toBe("");
    fireEvent.change(keyInput, { target: { value: FAKE_KEY } });
    fireEvent.click(screen.getByLabelText("J'ai compris que les questions, les extraits de pièces, les e-mails que je fais résumer, lire ou auxquels je fais répondre, mes notes d'entretien quand l'assistant les consulte et, pour les analyses et la recherche d'échéances dans les pièces, le texte des pièces de l'affaire quittent ce Mac."));
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Clé enregistrée (…abcd)")).toBeTruthy();
    expect(document.body.innerHTML).not.toContain(FAKE_KEY);
  });

  it("clé enregistrée : indice …abcd + « Remplacer » et « Supprimer la clé » ; la clé n'est jamais affichée", async () => {
    const { calls } = stubBackend(
      view({ mode: "online", effective: "online", hasKey: true, keyHint: "…abcd", consentAt: "2026-11-14T10:00:00.000Z" }),
    );
    render(<OnlineModelSection />);
    expect(await screen.findByText("Clé enregistrée (…abcd)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remplacer" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Supprimer la clé" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ mode: "local", apiKey: null });
  });

  it("modèle : liste blanche en libellés lisibles ; « Tester la connexion » → « Connexion réussie. »", async () => {
    stubBackend(view({ mode: "online", effective: "online", hasKey: true, keyHint: "…abcd", consentAt: "2026-11-14T10:00:00.000Z" }));
    render(<OnlineModelSection />);
    const select = await screen.findByLabelText<HTMLSelectElement>("Modèle");
    expect([...select.options].map((o) => o.textContent)).toEqual(MODELS.map((m) => m.label));
    fireEvent.click(screen.getByRole("button", { name: "Tester la connexion" }));
    expect(await screen.findByText("Connexion réussie.")).toBeTruthy();
  });

  it("modèle personnalisé : même champ et même mention « modèle non vérifié par Praxia » que l'accueil ; retenu, choisi, enregistré", async () => {
    const CUSTOM = "vendor/Custom-Model-7B";
    const { calls } = stubBackend(
      view({ mode: "online", effective: "online", hasKey: true, keyHint: "…abcd", consentAt: "2026-11-14T10:00:00.000Z" }),
    );
    render(<OnlineModelSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Modèle personnalisé" }));
    expect(screen.getByTestId("settings-custom-note").textContent).toBe("modèle non vérifié par Praxia");
    fireEvent.change(screen.getByTestId("settings-custom-model"), { target: { value: ` ${CUSTOM} ` } });
    fireEvent.click(screen.getByTestId("settings-custom-verify"));
    expect(await screen.findByText(`Modèle « ${CUSTOM} » retenu — modèle non vérifié par Praxia.`)).toBeTruthy();
    expect(calls.find((c) => c.url.endsWith("/v1/settings/ai-model/models"))?.body).toEqual({ providerId: "openrouter", customModelId: CUSTOM });
    const select = screen.getByLabelText<HTMLSelectElement>("Modèle");
    expect(select.value).toBe(CUSTOM);
    expect(select.selectedOptions[0]?.textContent).toBe(`${CUSTOM} (modèle non vérifié par Praxia)`);
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect((calls.find((c) => c.method === "PUT")?.body as { modelId?: string }).modelId).toBe(CUSTOM);
    // Après l'enregistrement, le modèle retenu reste affiché (la vue du serveur ne liste que les modèles de la fiche).
    await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>("Modèle").value).toBe(CUSTOM));
  });

  it("modèle personnalisé déjà retenu par le serveur : proposé et choisi, avec la mention « modèle non vérifié par Praxia »", async () => {
    const CUSTOM = "vendor/Custom-Model-7B";
    stubBackend(
      view({
        mode: "online",
        effective: "online",
        hasKey: true,
        keyHint: "…abcd",
        consentAt: "2026-11-14T10:00:00.000Z",
        modelId: CUSTOM,
        providers: [{ providerId: "openrouter", models: [...MODELS.map((m) => ({ id: m.id, origin: "table" })), { id: CUSTOM, origin: "unverified" }] }],
      }),
    );
    render(<OnlineModelSection />);
    const select = await screen.findByLabelText<HTMLSelectElement>("Modèle");
    expect([...select.options].map((o) => o.textContent)).toEqual([...MODELS.map((m) => m.label), `${CUSTOM} (modèle non vérifié par Praxia)`]);
    expect(select.value).toBe(CUSTOM);
  });

  it("libellé long d'un modèle personnalisé : tronqué proprement (ellipsis) et libellé complet en infobulle (liste et sélection)", async () => {
    const LONG = "organisation-tres-longue/un-modele-personnalise-au-nom-vraiment-interminable-instruct-2026-11-25-fp8-v3";
    const full = `${LONG} (modèle non vérifié par Praxia)`;
    stubBackend(
      view({
        mode: "online",
        effective: "online",
        hasKey: true,
        keyHint: "…abcd",
        consentAt: "2026-11-14T10:00:00.000Z",
        modelId: LONG,
        providers: [{ providerId: "openrouter", models: [{ id: LONG, origin: "unverified" }] }],
      }),
    );
    render(<OnlineModelSection />);
    const select = await screen.findByLabelText<HTMLSelectElement>("Modèle");
    expect(select.title).toBe(full);
    expect(select.className).toContain("truncate");
    expect([...select.options].find((o) => o.value === LONG)?.title).toBe(full);
    fireEvent.change(select, { target: { value: "qwen/qwen3.8-27b" } });
    expect(select.title).toBe("Qwen3.8 27B (recommandé)");
  });

  it("modèle personnalisé refusé : message du serveur, le modèle choisi ne change pas", async () => {
    const { calls } = stubBackend(
      view({ mode: "online", effective: "online", hasKey: true, keyHint: "…abcd", consentAt: "2026-11-14T10:00:00.000Z" }),
    );
    render(<OnlineModelSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Modèle personnalisé" }));
    fireEvent.change(screen.getByTestId("settings-custom-model"), { target: { value: "modèle invalide" } });
    fireEvent.click(screen.getByTestId("settings-custom-verify"));
    expect(await screen.findByText("Modèle refusé : identifiant invalide, recherche web ou routage automatique.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("settings-custom-cancel"));
    expect(screen.getByLabelText<HTMLSelectElement>("Modèle").value).toBe("qwen/qwen3.8-27b");
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("lien externe sûr pour créer une clé", async () => {
    stubBackend(view());
    render(<OnlineModelSection />);
    fireEvent.click(await screen.findByRole("switch", { name: "Modèle en ligne (OpenRouter)" }));
    const link = screen.getByRole("link", { name: /Créer une clé sur openrouter\.ai/ });
    expect(link.getAttribute("href")).toBe("https://openrouter.ai/keys");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("désactiver l'interrupteur repasse immédiatement en local", async () => {
    const { calls } = stubBackend(
      view({ mode: "online", effective: "online", hasKey: true, keyHint: "…abcd", consentAt: "2026-11-14T10:00:00.000Z" }),
    );
    render(<OnlineModelSection />);
    const sw = await screen.findByRole("switch", { name: "Modèle en ligne (OpenRouter)" });
    await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("true"));
    fireEvent.click(sw);
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ mode: "local" });
  });
  it("lot 5 F-2 : une ligne simple explique ce qu'est OpenRouter", async () => {
    stubBackend(view());
    render(<OnlineModelSection />);
    expect(
      await screen.findByText(
        "OpenRouter est un service en ligne, basé aux États-Unis, qui transmet vos demandes au fournisseur du modèle d'IA choisi et vous renvoie sa réponse.",
      ),
    ).toBeTruthy();
  });

  it("lot 5 F-2 : repli de développement (réglage local, IA effective en ligne, sans consentement) → état réel affiché, jamais un simple « éteint »", async () => {
    // Repli env : hôte non vérifié, aucun fournisseur nommé (lot d4).
    const { calls } = stubBackend(view({ mode: "local", effective: "online", consentAt: null, effectiveProviderId: "unverified" }));
    render(<OnlineModelSection />);
    const state = await screen.findByText(/^Modèle en ligne actif \(configuration de développement\)/);
    expect(state.textContent).toMatch(/partent déjà vers le fournisseur du modèle en ligne\./);
    expect(state.textContent).not.toMatch(/OpenRouter/);
    expect(screen.getByText("Actif (configuration de développement)")).toBeTruthy();
    const sw = screen.getByRole("switch", { name: "Modèle en ligne (OpenRouter)" });
    // L'interrupteur reste votre choix (consentement non donné) mais renvoie à l'état réel.
    expect(sw.getAttribute("aria-checked")).toBe("false");
    const describedBy = sw.getAttribute("aria-describedby") ?? "";
    expect(describedBy).not.toBe("");
    expect(document.getElementById(describedBy)?.textContent).toBe(state.textContent);
    // Le parcours de consentement reste le seul moyen d'activer pour de vrai.
    fireEvent.click(sw);
    expect(screen.getByLabelText("Clé API OpenRouter")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("lot 5 F-2 : réglage local réel → aucune mention « configuration de développement »", async () => {
    stubBackend(view());
    render(<OnlineModelSection />);
    await screen.findByText("Modèle en ligne (OpenRouter)");
    expect(screen.queryByText(/configuration de développement/)).toBeNull();
  });
});
