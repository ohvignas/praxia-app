import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

import { StoppedActionNotice, stoppedActionNotice, STOPPED_ACTION_TEXTS } from "../stopped-action";
import { useStopOutcomes } from "@/lib/agent/stop-outcomes-store";

beforeEach(() => {
  cleanup();
  useStopOutcomes.getState().reset();
});

/**
 * « Arrêter » pendant une écriture validée (création d'affaire, de document, envoi) : une écriture déjà lancée n'est
 * pas interrompue. La carte ne dit que ce que le serveur a constaté (réponse de /stop) : réussie, échouée, encore en
 * cours après 30 s ; sans issue connue, un texte neutre qui renvoie à l'affaire.
 */
describe("écriture validée puis « Arrêter »", () => {
  const cancelled = { type: "incomplete", reason: "cancelled" };
  const stopped = { approval: { approved: true }, result: undefined, status: cancelled };

  it("textes : neutre sans issue connue, puis un texte par issue", () => {
    expect(STOPPED_ACTION_TEXTS.unknown).toBe(
      "Arrêt demandé. Une action déjà lancée n'est pas interrompue : vérifiez le résultat dans l'affaire.",
    );
    expect(stoppedActionNotice(stopped)).toBe(STOPPED_ACTION_TEXTS.unknown);
    expect(stoppedActionNotice({ ...stopped, outcome: "succeeded" })).toBe(
      "Arrêt demandé : l'action déjà lancée a été menée à son terme.",
    );
    expect(stoppedActionNotice({ ...stopped, outcome: "failed" })).toBe(
      "Arrêt demandé : l'action déjà lancée a échoué. Vérifiez l'affaire avant de la relancer.",
    );
    expect(stoppedActionNotice({ ...stopped, outcome: "running" })).toBe(
      "Arrêt demandé : l'action déjà lancée était encore en cours après 30 secondes. Vérifiez le résultat dans l'affaire.",
    );
  });

  it("aucun message hors de ce cas : en attente, refusée, en cours, terminée", () => {
    expect(stoppedActionNotice({ approval: { approved: undefined }, result: undefined, status: cancelled })).toBeNull();
    expect(stoppedActionNotice({ approval: { approved: false }, result: undefined, status: cancelled })).toBeNull();
    expect(stoppedActionNotice({ approval: { approved: true }, result: undefined, status: { type: "running" } })).toBeNull();
    expect(stoppedActionNotice({ approval: { approved: true }, result: { id: "x" }, status: cancelled })).toBeNull();
    expect(stoppedActionNotice({ approval: undefined, result: undefined, status: cancelled })).toBeNull();
  });

  it("la carte affiche d'abord le texte neutre, puis l'issue rapportée par le serveur pour CET appel", () => {
    render(<StoppedActionNotice title="Création de l'affaire Dupont c/ Martin" toolCallId="w1" />);
    expect(screen.getByText("Création de l'affaire Dupont c/ Martin")).toBeTruthy();
    expect(screen.getByText(STOPPED_ACTION_TEXTS.unknown)).toBeTruthy();

    act(() => useStopOutcomes.getState().record([{ toolCallId: "autre", outcome: "succeeded" }]));
    expect(screen.getByText(STOPPED_ACTION_TEXTS.unknown)).toBeTruthy();

    act(() => useStopOutcomes.getState().record([{ toolCallId: "w1", outcome: "failed" }]));
    expect(screen.getByText(STOPPED_ACTION_TEXTS.failed)).toBeTruthy();
    expect(screen.queryByText(STOPPED_ACTION_TEXTS.succeeded)).toBeNull();
  });
});
