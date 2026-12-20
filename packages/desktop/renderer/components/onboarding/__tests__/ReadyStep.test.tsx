import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import { ReadyStep } from "../steps/ReadyStep";
import type { LegalPackInstallProgress, ModelInstallProgress, PraxiaBridge } from "../../../praxia-bridge.d";

function installBridge(bridge: Partial<PraxiaBridge>) {
  (window as unknown as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
}

beforeEach(() => {
  delete (window as unknown as { praxia?: Partial<PraxiaBridge> }).praxia;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: Partial<PraxiaBridge> }).praxia;
  vi.restoreAllMocks();
});

describe("ReadyStep", () => {
  it("affiche la projection et les deux CTA", () => {
    installBridge({});
    // Tout est fait : la projection « cabinet prêt » n'est affichée que dans ce cas.
    render(<ReadyStep onComplete={vi.fn()} checks={{ storage: true, library: "installed", recovery: "noted", charter: true }} />);

    expect(screen.getByText(/Posez votre première question juridique/)).not.toBeNull();
    expect(screen.getByRole("button", { name: /Découvrir Praxia \(visite de 2 min\)/ })).not.toBeNull();
    expect(screen.getByRole("button", { name: /Explorer seul/ })).not.toBeNull();
  });

  it("modèle sur ce Mac, bibliothèque locale : « Modèle sur ce Mac », jamais « Tout reste sur votre Mac »", () => {
    installBridge({});
    render(<ReadyStep onComplete={vi.fn()} modelLocation="local" />);
    expect(screen.getByText(/Modèle sur ce Mac/)).not.toBeNull();
    expect(screen.queryByText(/Tout reste sur votre Mac/)).toBeNull();
    expect(screen.getByText("Stockage local chiffré (AES-256)")).not.toBeNull();
  });

  it("bibliothèque en ligne : ne promet plus que tout reste sur le Mac", () => {
    installBridge({});
    render(<ReadyStep onComplete={vi.fn()} onlineLibrary />);
    expect(screen.queryByText(/Tout reste sur votre Mac\./)).toBeNull();
    expect(screen.queryByText(/100 % sur ce Mac/)).toBeNull();
    expect(screen.getByText(/La recherche juridique se fait en ligne/)).not.toBeNull();
    expect(screen.getByText("Bibliothèque juridique France, en ligne")).not.toBeNull();
    expect(screen.getByText("Stockage local chiffré (AES-256)")).not.toBeNull();
  });

  it("« Découvrir Praxia » → onComplete('tour') ; « Explorer seul » → onComplete('none')", () => {
    installBridge({});
    const onComplete = vi.fn();
    render(<ReadyStep onComplete={onComplete} />);

    fireEvent.click(screen.getByRole("button", { name: /Découvrir Praxia/ }));
    expect(onComplete).toHaveBeenLastCalledWith("tour");
    fireEvent.click(screen.getByRole("button", { name: /Explorer seul/ }));
    expect(onComplete).toHaveBeenLastCalledWith("none");
  });

  it("affiche l'état des téléchargements en cours (pack + modèle)", () => {
    let packCb: ((p: LegalPackInstallProgress) => void) | undefined;
    let modelCb: ((p: ModelInstallProgress) => void) | undefined;
    installBridge({
      onLegalPackInstallProgress: vi.fn((cb) => {
        packCb = cb;
        return () => {};
      }),
      onModelInstallProgress: vi.fn((cb) => {
        modelCb = cb;
        return () => {};
      }),
    });
    render(<ReadyStep onComplete={vi.fn()} />);

    act(() => {
      packCb?.({ percent: 42, phase: "download" });
      modelCb?.({ model: "gemma4:26b", status: "pulling", percent: 13 });
    });

    expect(screen.getByText(/Bibliothèque 42\s*%/)).not.toBeNull();
    expect(screen.getByText(/IA locale 13\s*%/)).not.toBeNull();
    expect(screen.queryByText(/gemma4/)).toBeNull();
    expect(screen.getByText(/vous pouvez utiliser Praxia pendant ce temps/i)).not.toBeNull();
  });

  it("téléchargements terminés (100 %) → la ligne de progression disparaît", () => {
    let packCb: ((p: LegalPackInstallProgress) => void) | undefined;
    installBridge({
      onLegalPackInstallProgress: vi.fn((cb) => {
        packCb = cb;
        return () => {};
      }),
      onModelInstallProgress: vi.fn().mockReturnValue(() => {}),
    });
    render(<ReadyStep onComplete={vi.fn()} />);

    act(() => packCb?.({ percent: 42, phase: "download" }));
    expect(screen.getByText(/Bibliothèque 42\s*%/)).not.toBeNull();
    act(() => packCb?.({ percent: 100, phase: "done" }));
    expect(screen.queryByText(/Bibliothèque \d+\s*%/)).toBeNull();
  });

  it("bridge sans événements de progression → rendu sans crash, pas de section téléchargements", () => {
    installBridge({});
    render(<ReadyStep onComplete={vi.fn()} />);
    expect(screen.queryByText(/Bibliothèque \d/)).toBeNull();
  });

  it("aucun halo décoratif (il débordait de la colonne et créait une barre horizontale)", () => {
    installBridge({});
    const { container } = render(<ReadyStep onComplete={vi.fn()} />);
    expect(container.querySelector("[data-festive]")).toBeNull();
    expect(container.innerHTML).not.toMatch(/-inset-x-/);
  });

  describe("coches tirées de l'état réel", () => {
    function line(label: RegExp): HTMLElement {
      const el = screen.getByText(label).closest("[data-ready-line]");
      if (!(el instanceof HTMLElement)) throw new Error("ligne introuvable");
      return el;
    }

    it("tout est fait : chaque ligne est marquée « fait » et le sous-titre invite à poser une première question", () => {
      installBridge({});
      render(
        <ReadyStep
          onComplete={vi.fn()}
          checks={{ storage: true, library: "installed", recovery: "noted", charter: true }}
        />,
      );
      expect(screen.getByText(/Posez votre première question/)).not.toBeNull();
      for (const label of [/Stockage local chiffré/, /^Bibliothèque juridique France$/, /^Phrase de récupération/, /^Charte acceptée/]) {
        expect(line(label).getAttribute("data-state")).toBe("done");
      }
    });

    it("phrase non notée et charte non acceptée : pas de coche, mention « à faire », sous-titre « Il reste des points à régler »", () => {
      installBridge({});
      render(
        <ReadyStep
          onComplete={vi.fn()}
          checks={{ storage: true, library: "installed", recovery: "not-noted", charter: false }}
        />,
      );
      expect(screen.getByText(/Il reste des points à régler/)).not.toBeNull();
      expect(line(/^Phrase de récupération/).getAttribute("data-state")).toBe("todo");
      expect(line(/^Phrase de récupération/).textContent).toMatch(/non notée/);
      expect(line(/^Charte/).getAttribute("data-state")).toBe("todo");
      expect(line(/^Charte/).textContent).toMatch(/à accepter/);
    });

    it("points à régler : le sous-titre ne propose pas de poser une première question", () => {
      installBridge({});
      render(<ReadyStep onComplete={vi.fn()} checks={{ storage: true, library: "none", recovery: "noted", charter: true }} />);
      expect(screen.getByText(/Il reste des points à régler/)).not.toBeNull();
      expect(screen.queryByText(/Posez votre première question juridique/)).toBeNull();
      expect(screen.getByText(/Il reste des points à régler/)).not.toBeNull();
    });

    it("stockage non choisi : la ligne stockage et la ligne sécurité ne sont pas cochées", () => {
      installBridge({});
      render(
        <ReadyStep
          onComplete={vi.fn()}
          checks={{ storage: false, library: "installed", recovery: "noted", charter: true }}
        />,
      );
      expect(line(/^Stockage local chiffré \(AES-256\)$/).getAttribute("data-state")).toBe("todo");
    });

    it("bibliothèque non installée : « à installer depuis les Réglages » ; en cours : « téléchargement en cours »", () => {
      installBridge({});
      const { rerender } = render(
        <ReadyStep onComplete={vi.fn()} checks={{ storage: true, library: "none", recovery: "noted", charter: true }} />,
      );
      expect(line(/^Bibliothèque juridique/).getAttribute("data-state")).toBe("todo");
      expect(line(/^Bibliothèque juridique/).textContent).toMatch(/à installer depuis les Réglages/);
      rerender(
        <ReadyStep onComplete={vi.fn()} checks={{ storage: true, library: "installing", recovery: "noted", charter: true }} />,
      );
      expect(line(/^Bibliothèque juridique/).getAttribute("data-state")).toBe("pending");
      expect(line(/^Bibliothèque juridique/).textContent).toMatch(/téléchargement en cours/);
      // Un téléchargement en cours ne retire pas le « Tout est prêt » : il continue en arrière-plan.
      expect(screen.getByText(/Posez votre première question/)).not.toBeNull();
    });

    it("bibliothèque en cours qui atteint 100 % : la ligne passe à « fait »", () => {
      let packCb: ((p: LegalPackInstallProgress) => void) | undefined;
      installBridge({
        onLegalPackInstallProgress: vi.fn((cb) => {
          packCb = cb;
          return () => {};
        }),
      });
      render(
        <ReadyStep onComplete={vi.fn()} checks={{ storage: true, library: "installing", recovery: "noted", charter: true }} />,
      );
      act(() => packCb?.({ percent: 100, phase: "done" }));
      expect(line(/^Bibliothèque juridique/).getAttribute("data-state")).toBe("done");
    });

    it("poste client : ni stockage, ni bibliothèque, ni phrase affichés", () => {
      installBridge({});
      render(
        <ReadyStep onComplete={vi.fn()} checks={{ storage: "n/a", library: "n/a", recovery: "n/a", charter: true }} />,
      );
      expect(screen.queryByText(/Stockage/)).toBeNull();
      expect(screen.queryByText(/^Bibliothèque juridique/)).toBeNull();
      expect(screen.queryByText(/^Phrase de récupération/)).toBeNull();
      expect(screen.queryByText(/Sécurité contrôlée/)).toBeNull();
      expect(line(/^Charte/).getAttribute("data-state")).toBe("done");
    });
  });

  describe("relecture design : bibliothèque et chiffrement", () => {
    function line(label: RegExp): HTMLElement {
      const el = screen.getByText(label).closest("[data-ready-line]");
      if (!(el instanceof HTMLElement)) throw new Error("ligne introuvable");
      return el;
    }

    it("bibliothèque en ligne sans licence : pas cochée, « licence à activer »", () => {
      installBridge({});
      render(<ReadyStep onComplete={vi.fn()} onlineLibrary checks={{ storage: true, library: "online", recovery: "noted", charter: true, license: false }} />);
      expect(line(/^Bibliothèque juridique/).getAttribute("data-state")).toBe("todo");
      expect(line(/^Bibliothèque juridique/).textContent).toMatch(/licence à activer/);
    });

    it("bibliothèque en ligne avec licence : cochée", () => {
      installBridge({});
      render(<ReadyStep onComplete={vi.fn()} onlineLibrary checks={{ storage: true, library: "online", recovery: "noted", charter: true, license: true }} />);
      expect(line(/^Bibliothèque juridique/).getAttribute("data-state")).toBe("done");
    });

    it("chiffrement : une seule ligne « Stockage local chiffré (AES-256) », cochée seulement quand le stockage est en place", () => {
      installBridge({});
      render(<ReadyStep onComplete={vi.fn()} checks={{ storage: false, library: "none", recovery: "noted", charter: true }} />);
      expect(line(/^Stockage local chiffré \(AES-256\)$/).getAttribute("data-state")).toBe("todo");
      expect(screen.queryByText(/Chiffrement AES-256 actif/)).toBeNull();
      expect(screen.queryByText(/Sécurité contrôlée/)).toBeNull();
    });
  });
});

describe("ReadyStep : activation en ligne refusée", () => {
  it("affiche l'erreur réelle et un bouton « Réessayer »", () => {
    const onRetryOnline = vi.fn();
    render(
      <ReadyStep
        onComplete={vi.fn()}
        modelLocation="online"
        onlineProviderName="Mistral AI"
        onlineError="Clé refusée par Mistral AI."
        onRetryOnline={onRetryOnline}
      />,
    );
    expect(screen.getByTestId("ready-online-error").textContent).toContain("Clé refusée par Mistral AI.");
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(onRetryOnline).toHaveBeenCalledTimes(1);
  });
});
