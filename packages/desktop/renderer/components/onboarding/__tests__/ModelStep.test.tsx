import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { modelChoicesForTier } from "@praxia/model-selector";
import type { Tier } from "@praxia/model-selector";
import { ModelStep, contextPagesHint } from "../steps/ModelStep";

const ALL_TIERS: Tier[] = ["leger", "standard", "bon", "pro", "elite"];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ModelStep", () => {
  it("affiche les 3 cartes Rapide / Équilibré / Puissant, toutes cliquables (aucune grisée)", () => {
    const choices = modelChoicesForTier("standard");
    render(<ModelStep choices={choices} selectedSlug={null} onSelect={vi.fn()} />);

    expect(screen.getByText("Rapide")).not.toBeNull();
    expect(screen.getByText("Équilibré")).not.toBeNull();
    expect(screen.getByText("Puissant")).not.toBeNull();
    // Plus jamais de carte inatteignable sur la machine détectée.
    expect(screen.queryByText(/Nécessite un Mac plus puissant/)).toBeNull();
    for (const card of document.querySelectorAll("[data-model-card]")) {
      expect(card.hasAttribute("disabled")).toBe(false);
    }
    // Vulgarisation : jamais de jargon sur les cartes.
    expect(document.body.textContent).not.toMatch(/tokens/i);
    // La « mémoire de travail » vit dans le popover ⓘ, pas sur la carte.
    expect(screen.queryByText(/pages/)).toBeNull();
  });

  it.each(ALL_TIERS)("palier %s : cartes par slug distinct (dédup), toutes sélectionnables", (tier) => {
    const choices = modelChoicesForTier(tier);
    render(<ModelStep choices={choices} selectedSlug={null} onSelect={vi.fn()} />);
    const cards = document.querySelectorAll("[data-model-card]");
    const ids = [...cards].map((c) => c.getAttribute("data-model-card"));
    // Une carte par slug unique : pas de doublon affiché (8 Go : fast===balanced).
    const uniqueSlugs = new Set(
      [choices.fast, choices.balanced, choices.powerful].map((m) => m.ollamaPullId),
    );
    expect(cards).toHaveLength(uniqueSlugs.size);
    expect(new Set(ids).size).toBe(ids.length);
    for (const card of cards) expect(card.hasAttribute("disabled")).toBe(false);
    cleanup();
  });

  it("palier leger 8 Go : 2 cartes seulement (qwen2b recommandé + qwen4b), pas 3 dont 2 identiques", () => {
    const choices = modelChoicesForTier("leger");
    render(<ModelStep choices={choices} selectedSlug={null} onSelect={vi.fn()} />);
    const cards = document.querySelectorAll("[data-model-card]");
    expect(cards).toHaveLength(2);
    const ids = [...cards].map((c) => c.getAttribute("data-model-card"));
    expect(ids).toContain("qwen3.5:2b");
    expect(ids).toContain("qwen3.5:4b");
    // La carte qwen2b porte le badge « Recommandé » (slot balanced = reco).
    const reco = screen.getByText("Recommandé").closest("[data-model-card]");
    expect(reco?.getAttribute("data-model-card")).toBe("qwen3.5:2b");
  });

  it("badge « Recommandé » (une ligne) sur la carte reco RAG — qwen (balanced)", () => {
    const choices = modelChoicesForTier("bon");
    render(<ModelStep choices={choices} selectedSlug={null} onSelect={vi.fn()} />);
    const badge = screen.getByText("Recommandé");
    const card = badge.closest("[data-model-card]");
    expect(card?.getAttribute("data-model-card")).toBe("qwen3.5:9b");
  });

  it("cartes qwen reco : « Rapide en recherche » ; cartes gemma : « plus lent en recherche »", () => {
    const choices = modelChoicesForTier("standard");
    render(<ModelStep choices={choices} selectedSlug={null} onSelect={vi.fn()} />);
    // Reco qwen (balanced) : mention RAG positive.
    const recoCard = document.querySelector('[data-model-card="qwen3.5:9b"]');
    expect(recoCard?.textContent).toMatch(/recommandé/i);
    expect(recoCard?.textContent).toMatch(/recherche/i);
    // Gemma (powerful) : mention « plus poussé, mais plus lent en recherche ».
    const gemmaCard = document.querySelector('[data-model-card="gemma4:12b"]');
    expect(gemmaCard?.textContent).toMatch(/poussé/i);
    expect(gemmaCard?.textContent).toMatch(/plus lent/i);
  });

  it("la carte sélectionnée porte aria-pressed=true (présélection = reco)", () => {
    const choices = modelChoicesForTier("standard");
    const recoSlug = choices[choices.recommended].slug;
    render(<ModelStep choices={choices} selectedSlug={recoSlug} onSelect={vi.fn()} />);
    const pressed = document.querySelector('[data-model-card][aria-pressed="true"]');
    expect(pressed?.getAttribute("data-model-card")).toBe("qwen3.5:9b");
  });

  it("cliquer une carte sélectionne son modèle (onSelect avec le slug)", () => {
    const choices = modelChoicesForTier("standard");
    const onSelect = vi.fn();
    render(<ModelStep choices={choices} selectedSlug={choices.balanced.slug} onSelect={onSelect} />);

    fireEvent.click(screen.getByText("Puissant").closest("[data-model-card]") as Element);
    expect(onSelect).toHaveBeenCalledWith(choices.powerful.slug);
  });

  it("le panneau de détails sous les cartes montre le modèle sélectionné (contexte en POINTS)", () => {
    const choices = modelChoicesForTier("standard");
    render(<ModelStep choices={choices} selectedSlug={choices.balanced.slug} onSelect={vi.fn()} />);

    const details = screen.getByTestId("model-details");
    // Le NOM du modèle ne doit PAS apparaître dans le panneau (réservé au tooltip ⓘ).
    expect(details.textContent).not.toContain("Qwen 3.5 9B");
    expect(details.textContent).not.toContain("qwen3.5:9b");
    expect(details.getAttribute("data-model-details")).toBe("qwen3.5:9b");
    expect(details.textContent).toContain("Vision");
    expect(details.textContent).toContain("Vitesse");
    expect(details.textContent).toContain("Raisonnement");
    // « Contexte » (pas « Mémoire ») et en points ●○ — jamais « 200 pages » en clair.
    expect(details.textContent).toContain("Contexte");
    expect(details.textContent).not.toMatch(/Mémoire/);
    expect(details.textContent).toMatch(/●/);
    expect(details.textContent).not.toMatch(/pages/);
    expect(details.textContent).toMatch(/≈ 6,6\u00a0Go/);
  });

  it("sans sélection, le panneau affiche la reco ; il suit la sélection", () => {
    const choices = modelChoicesForTier("standard");
    const { rerender } = render(<ModelStep choices={choices} selectedSlug={null} onSelect={vi.fn()} />);
    expect(screen.getByTestId("model-details").getAttribute("data-model-details")).toBe(
      choices[choices.recommended].ollamaPullId,
    );

    rerender(<ModelStep choices={choices} selectedSlug={choices.powerful.slug} onSelect={vi.fn()} />);
    expect(screen.getByTestId("model-details").getAttribute("data-model-details")).toBe(
      choices.powerful.ollamaPullId,
    );
  });

  it("le ⓘ est un tooltip au survol (Radix) : nom + tag du modèle, pas de popover cliquable", () => {
    const choices = modelChoicesForTier("standard");
    render(<ModelStep choices={choices} selectedSlug={null} onSelect={vi.fn()} />);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: /Détails du modèle/ })).toBeNull();
    // Le nom exact vit dans l'aria-label du bouton ⓘ voisin de la carte (révélé au survol), jamais
    // affiché en clair sur la carte.
    const balancedCard = document.querySelector('[data-model-card="qwen3.5:9b"]');
    const trigger = balancedCard?.parentElement?.querySelector('button[aria-label*="qwen3.5:9b"]');
    expect(trigger?.getAttribute("aria-label")).toContain("Qwen 3.5 9B");
  });

  it("sans choices (RAM pas encore connue) : état de chargement honnête", () => {
    render(<ModelStep choices={null} selectedSlug={null} onSelect={vi.fn()} />);
    expect(screen.getByText(/Analyse de votre Mac/)).not.toBeNull();
    expect(document.querySelectorAll("[data-model-card]")).toHaveLength(0);
  });

  it("plus de navigation interne : ni « Télécharger et continuer » ni « Choisir plus tard »", () => {
    const choices = modelChoicesForTier("standard");
    render(<ModelStep choices={choices} selectedSlug={null} onSelect={vi.fn()} />);
    expect(screen.queryByText(/Télécharger et continuer/)).toBeNull();
    expect(screen.queryByText(/Choisir plus tard/)).toBeNull();
    // La ligne de réassurance reste.
    expect(screen.getByText(/se télécharge en arrière-plan/)).not.toBeNull();
  });
});

describe("contextPagesHint (B11 : annonce « ≈ N pages » sur le contexte réel)", () => {
  it("modèle 256k sur un Mac à 16k : ≈ 26 pages, pas ≈ 410", () => {
    expect(contextPagesHint(262_144, 16_384)).toBe("≈ 26 pages de texte d'un coup");
    expect(contextPagesHint(262_144, 16_384)).not.toMatch(/410/);
  });
  it("borné par la fenêtre du modèle quand le contexte local est plus grand", () => {
    expect(contextPagesHint(32_768, 65_536)).toBe("≈ 51 pages de texte d'un coup");
  });
  it("contexte inconnu : aucune annonce chiffrée", () => {
    expect(contextPagesHint(262_144, null)).toBeUndefined();
    expect(contextPagesHint(262_144, undefined)).toBeUndefined();
  });
});

describe("ModelStep : ⓘ accessible", () => {
  it("chaque carte a un vrai bouton ⓘ (aria-label, size-6), hors du bouton de la carte ; badge en text-xs", () => {
    const choices = modelChoicesForTier("standard");
    render(<ModelStep choices={choices} selectedSlug={null} onSelect={vi.fn()} />);
    const infos = screen.getAllByRole("button", { name: /^Nom du modèle :/ });
    expect(infos.length).toBe(document.querySelectorAll("[data-model-card]").length);
    for (const b of infos) {
      expect(b.tagName).toBe("BUTTON");
      expect(b.className).toMatch(/\bsize-6\b/);
      expect(b.closest("[data-model-card]")).toBeNull();
    }
    const badge = screen.getByText("Recommandé");
    expect(badge.className).toMatch(/\btext-xs\b/);
    expect(badge.className).not.toMatch(/text-\[10px\]/);
  });
});

describe("P2 : cartes de modèle de même hauteur", () => {
  it("grille à lignes égales : chaque carte remplit sa cellule, contenu aligné en haut", () => {
    const choices = modelChoicesForTier("standard");
    render(<ModelStep choices={choices} selectedSlug={null} onSelect={vi.fn()} />);
    const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-model-card]"));
    expect(cards.length).toBeGreaterThan(1);
    const grille = cards[0]!.parentElement!.parentElement!;
    expect(grille.className).toMatch(/\bauto-rows-fr\b/);
    for (const c of cards) {
      expect(c.className).toMatch(/\bh-full\b/);
      expect(c.className).toMatch(/\bjustify-start\b/);
      expect(c.parentElement!.className).toMatch(/\bh-full\b/);
    }
  });
});
