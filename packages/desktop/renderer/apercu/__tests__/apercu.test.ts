import { describe, it, expect, vi, afterEach } from "vitest";
import { apercuDemande, amorcerApercu } from "../amorcage";
import { creerPontSimule, envelopperPont, PHRASE_APERCU, BASE_URL_APERCU } from "../pont-simule";
import { etatsAttendus, lireScenario, NOMS_SCENARIOS, SCENARIOS } from "../scenarios";
import { controlerMiseEnPage } from "../controle-mise-en-page";
import { resoudreEtape } from "../pilote-accueil";
import { installerHttpSimule } from "../http-simule";
import { CLES_ESSAI, CLES_REFUSEES } from "../cles-essai";
import { ONLINE_PROVIDER_IDS, providerKeyProblem } from "@praxia/model-selector/public";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  delete (window as { praxia?: unknown }).praxia;
});

describe("garde d'amorçage : les trois conditions", () => {
  const base = { dev: true, pontPresent: false, drapeauEnv: undefined, recherche: "?apercu=1" };

  it("s'active avec dev + pont absent + ?apercu=1", () => {
    expect(apercuDemande(base)).toBe(true);
  });
  it("s'active avec dev + pont absent + VITE_PRAXIA_APERCU=1 (sans paramètre d'URL)", () => {
    expect(apercuDemande({ ...base, recherche: "", drapeauEnv: "1" })).toBe(true);
  });
  it("ne s'active pas hors développement (build de production)", () => {
    expect(apercuDemande({ ...base, dev: false })).toBe(false);
    expect(apercuDemande({ ...base, dev: false, drapeauEnv: "1" })).toBe(false);
  });
  it("ne s'active jamais quand le vrai pont est présent (Electron)", () => {
    expect(apercuDemande({ ...base, pontPresent: true })).toBe(false);
    expect(apercuDemande({ ...base, pontPresent: true, drapeauEnv: "1" })).toBe(false);
  });
  it("ne s'active pas sans indicateur explicite", () => {
    expect(apercuDemande({ ...base, recherche: "" })).toBe(false);
    expect(apercuDemande({ ...base, recherche: "?apercu=0" })).toBe(false);
    expect(apercuDemande({ ...base, recherche: "?scenario=base-existante" })).toBe(false);
    expect(apercuDemande({ ...base, recherche: "", drapeauEnv: "0" })).toBe(false);
  });
  it("amorcerApercu laisse intact un vrai pont déjà présent", async () => {
    const vrai = { getStorageInfo: vi.fn() };
    (window as { praxia?: unknown }).praxia = vrai;
    window.history.replaceState(null, "", "/?apercu=1");
    expect(await amorcerApercu()).toBe(false);
    expect((window as { praxia?: unknown }).praxia).toBe(vrai);
    window.history.replaceState(null, "", "/");
  });
});

describe("scénarios", () => {
  it("chaque nom est connu, un nom inconnu retombe sur premiere-installation", () => {
    for (const n of NOMS_SCENARIOS) expect(lireScenario(`?scenario=${n}`).nom).toBe(n);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(lireScenario("?scenario=inexistant").nom).toBe("premiere-installation");
  });
  it("les paramètres d'URL ajustent le scénario", () => {
    const s = lireScenario("?scenario=premiere-installation&biblio=hors-ligne&refus=symlink&touchid=annule&ram=16&alerte=cloud-sync");
    expect(s).toMatchObject({ bibliotheque: "hors-ligne", refusStockage: "symlink", touchId: "annule", ramGo: 16, alertes: ["cloud-sync"] });
  });
  it("les étapes se résolvent par nom, alias ou numéro", () => {
    expect(resoudreEtape("1")).toBe("welcome");
    expect(resoudreEtape("stockage")).toBe("storage");
    expect(resoudreEtape("recovery")).toBe("recovery");
    expect(resoudreEtape("10")).toBeNull();
  });
});

describe("faux pont", () => {
  const pont = (nom: keyof typeof SCENARIOS, extra = "") => creerPontSimule(lireScenario(`?scenario=${nom}${extra}`), { latence: 0, dureeTelechargement: 0 });

  it("un appel de pont non simulé produit une erreur lisible (console + promesse rejetée)", async () => {
    const erreur = vi.spyOn(console, "error").mockImplementation(() => {});
    const journal = { appels: [] as string[] };
    const p = envelopperPont({ connue: () => 1 } as Record<string, unknown>, journal) as Record<string, (...a: unknown[]) => unknown>;
    await expect(p.methodeInventee!()).rejects.toThrow(/méthode du pont non simulée : window\.praxia\.methodeInventee/);
    expect(erreur).toHaveBeenCalledWith(expect.stringContaining("window.praxia.methodeInventee"));
    expect(journal.appels).toEqual(["window.praxia.methodeInventee"]);
    // Un objet imbriqué (link, mcp) est lui aussi surveillé.
    const imbrique = envelopperPont({ link: {} } as Record<string, unknown>, journal) as { link: Record<string, () => Promise<unknown>> };
    await expect(imbrique.link.autre!()).rejects.toThrow(/window\.praxia\.link\.autre/);
    // Les clés lues par les promesses ne sont pas des méthodes : pas de faux « thenable ».
    expect((p as Record<string, unknown>).then).toBeUndefined();
  });

  it("chaque refus typé du sélecteur de dossier, avec chiffres pour l'espace", async () => {
    const espace = await pont("espace-insuffisant").pont.chooseStorage({ chatModel: { modelId: "x" } });
    expect(espace).toMatchObject({ configured: false, code: "insufficient-space" });
    expect((espace as { availableBytes: number }).availableBytes).toBeLessThan((espace as { requiredBytes: number }).requiredBytes);
    for (const code of ["not-writable", "cloud-synced", "symlink", "trial-profile"] as const) {
      expect(await pont("premiere-installation", `&refus=${code}`).pont.chooseStorage()).toMatchObject({ configured: false, code });
    }
    expect(await pont("premiere-installation", "&refus=annule").pont.chooseStorage()).toEqual({ configured: false, canceled: true });
    expect(await pont("premiere-installation").pont.chooseStorage()).toMatchObject({ configured: true });
  });

  it("services → phrase en attente → confirmée ; Touch ID succès / annulé / indisponible", async () => {
    const { pont: p } = pont("premiere-installation");
    expect(await p.getSetupMnemonicStatus()).toBe("absent");
    const signal = vi.fn();
    p.onRecoveryStatusChanged(signal);
    await p.startLocalServices();
    expect(signal).toHaveBeenCalledOnce();
    expect(await p.getSetupMnemonic()).toBe(PHRASE_APERCU);
    await p.ackSetupMnemonic();
    expect(await p.getSetupMnemonic()).toBeNull();
    expect(await pont("base-existante").pont.unlock()).toEqual({ ready: true });
    expect(await pont("base-existante", "&touchid=annule").pont.unlock()).toEqual({ ready: false, canceled: true });
    await expect(pont("base-existante", "&touchid=indisponible").pont.unlock()).rejects.toThrow(/Touch ID/);
  });

  it("téléchargement de modèle simulé : progression jusqu'à 100 %", async () => {
    const { pont: p } = pont("modele-local");
    await p.chooseStorage();
    const pourcents: number[] = [];
    p.onModelInstallProgress((e) => pourcents.push(e.percent ?? -1));
    await p.installModel("qwen3.5:9b");
    expect(pourcents.at(-1)).toBe(100);
    expect(pourcents.length).toBeGreaterThan(5);
  });

  it("fournisseurs en ligne : toute clé au BON format est acceptée, la clé « refusée » garde le cas d'erreur", async () => {
    const { onlineProviders: o } = pont("tout-en-ligne").pont;
    const vraie = `sk-or-v1-${"a1b2c3d4".repeat(8)}`; // forme d'une vraie clé collée (fictive)
    await o.setKey({ providerId: "openrouter", apiKey: vraie });
    expect(await o.testKey({ providerId: "openrouter" })).toMatchObject({ ok: true });
    await o.setKey({ providerId: "openrouter", apiKey: CLES_ESSAI.openrouter });
    expect(await o.testKey({ providerId: "openrouter" })).toMatchObject({ ok: true });
    await o.setKey({ providerId: "openrouter", apiKey: CLES_REFUSEES.openrouter });
    expect(await o.testKey({ providerId: "openrouter" })).toMatchObject({ ok: false, outcome: "key_refused" });
    await o.setKey({ providerId: "mistral", apiKey: CLES_ESSAI.mistral });
    expect(await o.testKey({ providerId: "mistral" })).toMatchObject({ ok: true });
    await o.setKey({ providerId: "mistral", apiKey: "sk-valide-essai" });
    expect(await o.testKey({ providerId: "mistral" })).toMatchObject({ ok: false });
    // Clés d'essai au format exact de chaque fournisseur.
    expect(CLES_ESSAI.openrouter).toMatch(/^sk-or-v1-[0-9a-f]{64}$/);
    expect(CLES_ESSAI.mistral).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(CLES_REFUSEES.mistral).toMatch(/^[A-Za-z0-9]{32}$/);
  });

  it("Scaleway, OVHcloud, OpenAI : clés d'essai à la forme du fournisseur, modèles simulés propres à chacun", async () => {
    const { onlineProviders: o } = pont("tout-en-ligne").pont;
    expect(CLES_ESSAI.scaleway).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(CLES_ESSAI.ovhcloud).toMatch(/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(CLES_ESSAI.openai).toMatch(/^sk-proj-/);
    for (const id of ["scaleway", "ovhcloud", "openai"] as const) {
      const r = (await o.refreshModels({ providerId: id })) as { ok: true; models: { id: string }[] };
      expect(r.models.map((m) => m.id).every((m) => m.startsWith(`apercu-${id}-`)), id).toBe(true);
    }
  });

  it("Infomaniak (fournisseur=infomaniak) : clé d'essai, identifiant de produit lu sur le compte simulé ou saisi, modèles propres", async () => {
    const { onlineProviders: o } = pont("tout-en-ligne").pont;
    expect(providerKeyProblem("infomaniak", CLES_ESSAI.infomaniak)).toBeNull();
    // Champ laissé vide : un seul produit sur le compte simulé, retenu.
    expect(await o.setKey({ providerId: "infomaniak", apiKey: CLES_ESSAI.infomaniak })).toMatchObject({
      providerId: "infomaniak",
      hasKey: true,
      productId: "88353",
      products: [{ productId: "88353" }],
    });
    expect(await o.testKey({ providerId: "infomaniak" })).toMatchObject({ ok: true });
    // Identifiant saisi : gardé tel quel, sans liste de produits.
    const saisi = await o.setKey({ providerId: "infomaniak", apiKey: CLES_ESSAI.infomaniak, productId: "66437" });
    expect(saisi).toMatchObject({ productId: "66437" });
    expect(saisi).not.toHaveProperty("products");
    const r = (await o.refreshModels({ providerId: "infomaniak" })) as { ok: true; models: { id: string }[] };
    expect(r.models.map((m) => m.id)).toEqual(["apercu-infomaniak-small", "apercu-infomaniak-large"]);
    // Les autres fournisseurs n'ont pas d'identifiant de produit.
    expect(await o.setKey({ providerId: "mistral", apiKey: CLES_ESSAI.mistral })).not.toHaveProperty("productId");
  });

  it("modèle personnalisé : même règle que le principal (retenu, non vérifié ; routage automatique refusé)", async () => {
    const o = pont("tout-en-ligne").pont.onlineProviders;
    expect(await o.verifyCustomModel({ providerId: "scaleway", modelId: "vendor/Perso-7B" })).toEqual({
      ok: true,
      models: [{ id: "vendor/Perso-7B", label: "vendor/Perso-7B", contextTokens: null, priceTier: null, origin: "unverified" }],
    });
    expect(await o.verifyCustomModel({ providerId: "openrouter", modelId: "openrouter/auto" })).toMatchObject({ ok: false, reason: "forbidden" });
  });

  it("échec de clé simulé (&echec=cle-effacement) : listé, levé par « Réessayer »", async () => {
    const s = lireScenario("?scenario=tout-en-ligne&echec=cle-effacement");
    const { onlineProviders: o } = creerPontSimule(s).pont;
    expect((await o.list()).failures).toEqual([{ providerId: "mistral", kind: "clear", keyPresent: true }]);
    await o.retry();
    expect((await o.list()).failures).toEqual([]);
  });

  it("chaque clé d'essai et chaque clé « refusée » passe la règle de format unique, pour chaque fournisseur", async () => {
    const { onlineProviders: o } = pont("tout-en-ligne").pont;
    for (const id of ONLINE_PROVIDER_IDS) {
      expect(providerKeyProblem(id, CLES_ESSAI[id]), id).toBeNull();
      expect(providerKeyProblem(id, CLES_REFUSEES[id]), id).toBeNull();
      await o.setKey({ providerId: id, apiKey: CLES_ESSAI[id] });
      expect(await o.testKey({ providerId: id }), id).toMatchObject({ ok: true });
      await o.setKey({ providerId: id, apiKey: CLES_REFUSEES[id] });
      expect(await o.testKey({ providerId: id }), id).toMatchObject({ ok: false, outcome: "key_refused" });
    }
  });

  it("la clé saisie ne part ni en console, ni dans le localStorage, ni dans une requête", async () => {
    const espions = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const stockage = vi.spyOn(Storage.prototype, "setItem");
    const requete = vi.fn(() => Promise.reject(new Error("réseau interdit")));
    vi.stubGlobal("fetch", requete);
    const journal = { appels: [] as string[] };
    const { pont: brut } = pont("tout-en-ligne");
    const p = envelopperPont(brut as unknown as Record<string, unknown>, journal) as unknown as typeof brut;
    const cle = `sk-or-v1-${"9f8e7d6c".repeat(8)}`;
    await p.onlineProviders.setKey({ providerId: "openrouter", apiKey: cle });
    await p.onlineProviders.testKey({ providerId: "openrouter" });
    await p.onlineProviders.refreshModels({ providerId: "openrouter" });
    const vu = JSON.stringify([
      ...espions.flatMap((s) => s.mock.calls),
      stockage.mock.calls,
      requete.mock.calls,
      journal.appels,
      Object.entries(window.localStorage),
    ]);
    expect(vu).not.toContain(cle);
    expect(vu).not.toContain("9f8e7d6c");
    vi.unstubAllGlobals();
  });

  it("bibliothèque : en ligne (sources, temps de réponse) / hors ligne", async () => {
    const enLigne = await pont("tout-en-ligne").pont.getLegalApiHealth();
    expect(enLigne).toMatchObject({ kind: "ok", latencyMs: expect.any(Number) });
    expect(await pont("bibliotheque-en-panne").pont.getLegalApiHealth()).toMatchObject({ kind: "offline" });
  });
});

describe("faux serveur local", () => {
  it("sert les routes simulées, répond 501 lisible ailleurs, bloque tout appel sortant", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const journal = installerHttpSimule(window);
    const affaires = await (await window.fetch(`${BASE_URL_APERCU}/v1/cases`)).json();
    expect(affaires.data.length).toBeGreaterThan(0);
    const inconnue = await window.fetch(`${BASE_URL_APERCU}/v1/route-inventee`);
    expect(inconnue.status).toBe(501);
    expect((await inconnue.json()).error.message).toMatch(/non simulée pour GET \/v1\/route-inventee/);
    await expect(window.fetch("https://exemple.com/v1/x")).rejects.toThrow(/appel réseau sortant bloqué/);
    expect(journal).toEqual({ nonSimules: ["GET /v1/route-inventee"], sortantsBloques: ["GET https://exemple.com/v1/x"] });
  });
});

describe("faux serveur local : modèle personnalisé (Réglages › Modèle en ligne)", () => {
  it("même règle que le serveur : retenu « unverified » hors liste, refus d'un identifiant mal formé", async () => {
    installerHttpSimule(window);
    const post = async (customModelId: string) =>
      (await window.fetch(`${BASE_URL_APERCU}/v1/settings/ai-model/models`, {
        method: "POST",
        body: JSON.stringify({ providerId: "openrouter", customModelId }),
      })).json();
    expect(await post(" vendor/Custom-Model-7B ")).toEqual({
      ok: true,
      models: [{ id: "vendor/Custom-Model-7B", label: "vendor/Custom-Model-7B", contextTokens: null, priceTier: null, origin: "unverified" }],
    });
    expect(await post("modèle invalide")).toMatchObject({ ok: false, reason: "forbidden" });
  });
});

describe("contrôle : état attendu du scénario", () => {
  it("état attendu absent : le contrôle échoue et le dit ; présent : il passe", () => {
    document.body.innerHTML = `<div data-testid="onboarding-wizard"><div data-step="pack"><p>Bibliothèque</p></div><footer data-testid="onboarding-footer"><button>Suivant</button></footer></div>`;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ x: 10, y: 10, width: 100, height: 40, left: 10, top: 10, right: 110, bottom: 50, toJSON: () => ({}) }) as DOMRect,
    );
    const attendus = [{ nom: "bibliothèque indisponible", selecteur: '[data-testid="library-unavailable"]' }];
    const absent = controlerMiseEnPage(window, attendus);
    expect(absent.etatsAttendus).toEqual([{ nom: "bibliothèque indisponible", present: false }]);
    expect(absent.ok).toBe(false);

    document.querySelector("[data-step]")!.insertAdjacentHTML("beforeend", `<p data-testid="library-unavailable">Indisponible</p>`);
    const present = controlerMiseEnPage(window, attendus);
    expect(present.etatsAttendus).toEqual([{ nom: "bibliothèque indisponible", present: true }]);
    expect(present.ok).toBe(true);
  });

  it("texte attendu : cherché dans l'écran courant", () => {
    document.body.innerHTML = `<div data-step="storage"><p>Dossier synchronisé avec iCloud Drive</p></div>`;
    expect(controlerMiseEnPage(window, [{ nom: "alerte iCloud", texte: /iCloud/ }]).etatsAttendus[0]?.present).toBe(true);
    expect(controlerMiseEnPage(window, [{ nom: "alerte iCloud", texte: /Dropbox/ }]).etatsAttendus[0]?.present).toBe(false);
  });

  it("chaque scénario déclare l'état qu'il doit montrer à son étape", () => {
    const noms = (s: Parameters<typeof etatsAttendus>[0], e: string) => etatsAttendus(s, e).map((a) => a.nom);
    expect(noms(SCENARIOS["tout-en-ligne"], "model")).toEqual(["modèle en ligne choisi"]);
    expect(noms(SCENARIOS["bibliotheque-en-panne"], "pack")).toEqual([
      "bibliothèque indisponible",
      "réessayer, sans « Continuer sans bibliothèque »",
      "France cochée",
    ]);
    expect(noms(SCENARIOS["espace-insuffisant"], "storage")).toEqual(["espace insuffisant"]);
    expect(noms({ ...SCENARIOS["premiere-installation"], alertes: ["cloud-sync"] }, "storage")).toEqual(["alerte iCloud"]);
    expect(noms(SCENARIOS["premiere-installation"], "storage")).toEqual([]);
    expect(noms(SCENARIOS["tout-en-ligne"], "pack")).toEqual(["France cochée", "total des documents"]);
    expect(noms(SCENARIOS["mode-essai"], "storage")).toEqual(["mode essai : message", "mode essai : dossier non modifiable"]);
    expect(etatsAttendus(SCENARIOS["mode-essai"], "storage").map((a) => a.selecteur)).toEqual([
      '[data-testid="storage-trial"]',
      '[data-testid="storage-choose"]:disabled',
    ]);
  });
});

describe("contrôle de mise en page", () => {
  function rect(x: number, y: number, w: number, h: number) {
    return { x, y, width: w, height: h, left: x, top: y, right: x + w, bottom: y + h, toJSON: () => ({}) } as DOMRect;
  }

  it("écran sain : verdict ok", () => {
    document.body.innerHTML = `<div data-testid="onboarding-wizard"><footer data-testid="onboarding-footer"><button>Suivant</button></footer></div>`;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => rect(10, 10, 100, 40));
    const r = controlerMiseEnPage(window);
    expect(r).toMatchObject({ pageDefile: false, accueilDepasse: false, piedVisible: true, ok: true });
  });

  it("détecte un débordement fabriqué : accueil qui dépasse, pied hors fenêtre, texte tronqué, petite cible", () => {
    document.body.innerHTML = `
      <div data-testid="onboarding-wizard">
        <p id="long" style="overflow:hidden">Un texte beaucoup trop long pour sa boîte</p>
        <button id="mini">x</button>
        <footer data-testid="onboarding-footer"><button id="suivant">Suivant</button></footer>
      </div>`;
    const h = window.innerHeight;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.id === "mini") return rect(10, 10, 12, 12);
      if (this.dataset.testid === "onboarding-footer" || this.id === "suivant") return rect(10, h - 20, 200, 60);
      return rect(10, 10, 100, 40);
    });
    const assistant = document.querySelector<HTMLElement>('[data-testid="onboarding-wizard"]')!;
    Object.defineProperty(assistant, "scrollHeight", { value: 1200 });
    Object.defineProperty(assistant, "clientHeight", { value: 700 });
    const long = document.getElementById("long")!;
    Object.defineProperty(long, "scrollWidth", { value: 400 });
    Object.defineProperty(long, "clientWidth", { value: 100 });

    const r = controlerMiseEnPage(window);
    expect(r.accueilDepasse).toBe(true);
    expect(r.piedVisible).toBe(false);
    expect(r.horsFenetre.map((e) => e.element).join()).toMatch(/onboarding-footer/);
    expect(r.textesTronques[0]?.element).toMatch(/#long/);
    expect(r.petitesCibles[0]?.element).toMatch(/#mini/);
    expect(r.ok).toBe(false);
  });

  it("cartes de modèle : hauteurs égales à 1 px près, sinon le contrôle échoue", () => {
    document.body.innerHTML = `<div data-testid="onboarding-wizard"><div>
      <button data-model-card="a">A</button><button data-model-card="b">B</button><button data-model-card="c">C</button>
    </div><footer data-testid="onboarding-footer"><button>Suivant</button></footer></div>`;
    let hb = 120.5;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.dataset.modelCard === "b") return rect(220, 10, 100, hb);
      if (this.dataset.modelCard) return rect(10, 10, 100, 120);
      return rect(10, 10, 100, 40);
    });
    expect(controlerMiseEnPage(window).cartesInegales).toEqual([]);
    expect(controlerMiseEnPage(window).ok).toBe(true);
    hb = 104;
    const r = controlerMiseEnPage(window);
    expect(r.cartesInegales).toHaveLength(1);
    expect(r.cartesInegales[0]?.element).toMatch(/« B »/);
    expect(r.cartesInegales[0]?.detail).toBe("hauteurs 104 à 120 px");
    expect(r.ok).toBe(false);
  });

  it("détecte le défilement interne d'un conteneur visible (onboarding-scroll), et seulement en overflow auto/scroll", () => {
    document.body.innerHTML = `
      <div data-testid="onboarding-wizard">
        <div data-testid="onboarding-scroll" style="overflow-y:auto"><p>Contenu</p></div>
        <div id="coupe" style="overflow:hidden"><p>Contenu coupé, signalé ailleurs</p></div>
        <footer data-testid="onboarding-footer"><button>Suivant</button></footer>
      </div>`;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => rect(10, 10, 100, 40));
    const zone = document.querySelector<HTMLElement>('[data-testid="onboarding-scroll"]')!;
    const coupe = document.getElementById("coupe")!;
    for (const el of [zone, coupe]) {
      Object.defineProperty(el, "scrollHeight", { value: 900, configurable: true });
      Object.defineProperty(el, "clientHeight", { value: 500, configurable: true });
    }
    const r = controlerMiseEnPage(window);
    expect(r.defilementInterne.map((e) => e.element)).toEqual([expect.stringMatching(/onboarding-scroll/)]);
    expect(r.defilementInterne[0]?.detail).toMatch(/900/);
    expect(r.ok).toBe(false);

    // Contenu qui tient (1 px de marge d'arrondi) : rien à signaler.
    Object.defineProperty(zone, "scrollHeight", { value: 501, configurable: true });
    const sain = controlerMiseEnPage(window);
    expect(sain.defilementInterne).toEqual([]);
    expect(sain.ok).toBe(true);
  });

  it("défilement interne : la règle stricte ne vaut que pour l'accueil (Réglages défilent légitimement)", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => rect(10, 10, 100, 40));
    const faireDefiler = (el: HTMLElement) => {
      Object.defineProperty(el, "scrollHeight", { value: 1400, configurable: true });
      Object.defineProperty(el, "clientHeight", { value: 600, configurable: true });
    };
    // Réglages : pas d'assistant d'accueil, une zone de contenu qui défile.
    document.body.innerHTML = `<main data-testid="settings-scroll" style="overflow-y:auto"><p>Réglages</p></main>`;
    faireDefiler(document.querySelector<HTMLElement>('[data-testid="settings-scroll"]')!);
    const reglages = controlerMiseEnPage(window);
    expect(reglages.defilementInterne).toEqual([]);
    expect(reglages.ok).toBe(true);

    // Accueil : la même zone qui défile reste un échec signalé.
    document.body.innerHTML = `
      <div data-testid="onboarding-wizard">
        <main data-step="model" style="overflow-y:auto"><p>Modèle</p></main>
        <footer data-testid="onboarding-footer"><button>Suivant</button></footer>
      </div>`;
    faireDefiler(document.querySelector<HTMLElement>("main")!);
    const accueil = controlerMiseEnPage(window);
    expect(accueil.defilementInterne).toHaveLength(1);
    expect(accueil.ok).toBe(false);
  });

  it("exception nommée (data-apercu-defilement) : listée à part, sans faire échouer le contrôle", () => {
    document.body.innerHTML = `
      <div data-testid="onboarding-wizard">
        <div data-testid="charter-viewer" data-apercu-defilement="charte" style="overflow-y:auto"><p>Charte</p></div>
        <footer data-testid="onboarding-footer"><button>Suivant</button></footer>
      </div>`;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => rect(10, 10, 100, 40));
    const zone = document.querySelector<HTMLElement>('[data-testid="charter-viewer"]')!;
    Object.defineProperty(zone, "scrollHeight", { value: 900, configurable: true });
    Object.defineProperty(zone, "clientHeight", { value: 300, configurable: true });
    const r = controlerMiseEnPage(window);
    expect(r.defilementInterne).toEqual([]);
    expect(r.defilementAutorise).toEqual(["charte"]);
    expect(r.ok).toBe(true);
  });
});
