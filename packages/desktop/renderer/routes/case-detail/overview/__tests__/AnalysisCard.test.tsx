import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { UseCaseAnalysisResult } from "@/hooks/useCaseAnalysis";
import { AnalysisCard } from "../AnalysisCard";
import { StrengthsCard } from "../StrengthsCard";

const base: UseCaseAnalysisResult = {
  content: "",
  status: "loading",
  generatedAt: null,
  error: null,
  sources: [],
  elapsedSeconds: 12,
  generate: vi.fn(),
  abort: vi.fn(),
  truncated: false,
  saveFailed: false,
  retrySave: vi.fn(),
};

afterEach(cleanup);

describe("AnalysisCard progression", () => {
  it("avant le premier delta : « Lecture des pièces de l'affaire… » et « 12 s »", () => {
    render(<AnalysisCard title="Synthèse" cta="Générer" subject="la synthèse" analysis={base} />);
    expect(screen.getByRole("status").textContent).toBe("Lecture des pièces de l'affaire…");
    expect(screen.getByText("12 s")).toBeTruthy();
  });

  it("après le premier delta : le texte partiel s'affiche", () => {
    render(<AnalysisCard title="Synthèse" cta="Générer" subject="la synthèse" analysis={{ ...base, content: "Le salarié" }} />);
    expect(screen.getByText(/Le salarié/)).toBeTruthy();
    expect(screen.queryByText(/Lecture des pièces/)).toBeNull();
  });
});

describe("AnalysisCard erreur", () => {
  it("affiche le message français de l'échec, jamais de texte technique", () => {
    render(
      <AnalysisCard
        title="Synthèse"
        cta="Générer"
        subject="la synthèse"
        analysis={{ ...base, status: "error", error: new Error(JSON.stringify({ code: "ai_unreachable" })) }}
      />,
    );
    expect(screen.getByText(/le moteur d'IA de ce Mac ne s'est pas lancé/)).toBeTruthy();
    expect(screen.queryByText(/code/)).toBeNull();
  });
});

describe("AnalysisCard enregistrement", () => {
  it("fix 2 : « Non enregistré. » + « Réessayer » quand l'enregistrement a échoué", () => {
    const retrySave = vi.fn();
    render(
      <AnalysisCard
        title="Synthèse"
        cta="Générer"
        subject="la synthèse"
        analysis={{ ...base, status: "done", content: "Texte", saveFailed: true, retrySave }}
      />,
    );
    expect(screen.getByText("Non enregistré.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Réessayer l'enregistrement" }));
    expect(retrySave).toHaveBeenCalledTimes(1);
  });

  it("enregistré : aucune mention", () => {
    render(<AnalysisCard title="Synthèse" cta="Générer" subject="la synthèse" analysis={{ ...base, status: "done", content: "Texte" }} />);
    expect(screen.queryByText("Non enregistré.")).toBeNull();
  });
});

describe("lot 5 UX-14 / UX-2 : noms accessibles distincts, cibles ≥ 24 px", () => {
  it("« Générer » et « Régénérer » portent le sujet de la carte (la synthèse, l'enjeu financier, les forces et faiblesses)", () => {
    render(
      <>
        <AnalysisCard title="Synthèse" cta="x" subject="la synthèse" analysis={{ ...base, status: "idle" }} />
        <AnalysisCard title="Enjeu" cta="x" subject="l'enjeu financier" analysis={{ ...base, status: "idle" }} />
        <StrengthsCard analysis={{ ...base, status: "idle" }} />
      </>,
    );
    expect(screen.getByRole("button", { name: "Générer la synthèse" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Générer l'enjeu financier" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Générer les forces et faiblesses" })).toBeTruthy();
  });

  it("« Régénérer » : nom distinct et hauteur mini 24 px", () => {
    render(
      <>
        <AnalysisCard title="Synthèse" cta="x" subject="la synthèse" analysis={{ ...base, status: "done", content: "T" }} />
        <StrengthsCard analysis={{ ...base, status: "done", content: "T" }} />
      </>,
    );
    for (const name of ["Régénérer la synthèse", "Régénérer les forces et faiblesses"]) {
      expect(screen.getByRole("button", { name }).className).toMatch(/\bmin-h-6\b/);
    }
  });
});

describe("Régénérer une analyse : confirmation d'abord", () => {
  it.each([
    ["synthèse", "Régénérer la synthèse", "Régénérer la synthèse ?"],
    ["forces", "Régénérer les forces et faiblesses", "Régénérer les forces et faiblesses ?"],
  ])("%s : le texte actuel n'est remplacé qu'après « Régénérer » dans le dialogue", async (kind, button, title) => {
    const generate = vi.fn();
    const analysis = { ...base, status: "done" as const, content: "Texte relu", generate };
    render(
      kind === "synthèse" ? (
        <AnalysisCard title="Synthèse" cta="x" subject="la synthèse" analysis={analysis} />
      ) : (
        <StrengthsCard analysis={analysis} />
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: button }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain(title);
    expect(generate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(generate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: button }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Régénérer" }));
    expect(generate).toHaveBeenCalledTimes(1);
  });
});

describe("lot 2 n° 19 : arrêter et texte coupé", () => {
  it("pendant la génération : « Arrêter » sur la synthèse et sur les forces et faiblesses", () => {
    const abort = vi.fn();
    render(<AnalysisCard title="Synthèse" cta="Générer" subject="la synthèse" analysis={{ ...base, abort }} />);
    fireEvent.click(screen.getByRole("button", { name: "Arrêter la synthèse" }));
    expect(abort).toHaveBeenCalledTimes(1);
    cleanup();
    const abort2 = vi.fn();
    render(<StrengthsCard analysis={{ ...base, content: "## Forces\n- a", abort: abort2 }} />);
    fireEvent.click(screen.getByRole("button", { name: "Arrêter les forces et faiblesses" }));
    expect(abort2).toHaveBeenCalledTimes(1);
  });

  it("forces et faiblesses avant le premier texte : phase annoncée et durée", () => {
    render(<StrengthsCard analysis={base} />);
    expect(screen.getByRole("status").textContent).toBe("Lecture des pièces de l'affaire…");
    expect(screen.getByText("12 s")).toBeTruthy();
  });

  it("terminé : pas de bouton « Arrêter »", () => {
    render(<AnalysisCard title="Synthèse" cta="Générer" subject="la synthèse" analysis={{ ...base, status: "done", content: "Texte" }} />);
    expect(screen.queryByRole("button", { name: /Arrêter/ })).toBeNull();
  });

  it("texte coupé : avertissement sur la synthèse et sur les forces et faiblesses", () => {
    const cut = { ...base, status: "done" as const, content: "Texte coupé", truncated: true };
    render(<AnalysisCard title="Synthèse" cta="Générer" subject="la synthèse" analysis={cut} />);
    expect(screen.getByRole("alert").textContent).toContain(
      "Texte coupé avant la fin : cette analyse incomplète n'est pas enregistrée. Relancez-la.",
    );
    cleanup();
    render(<StrengthsCard analysis={cut} />);
    expect(screen.getByRole("alert").textContent).toContain("Texte coupé avant la fin");
  });
});
