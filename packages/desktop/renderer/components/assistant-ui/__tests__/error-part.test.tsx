import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { AssistantErrorNotice } from "../thread";

afterEach(cleanup);

/**
 * Rendu du bandeau d'erreur d'un message assistant (composant présentational,
 * monté dans thread.tsx via MessagePrimitive.Error, erreur lue par parseAgentError).
 *
 * L'annulation du run au changement de fil (PraxiaAgentRuntime/ActiveThreadTracker)
 * dépend du runtime assistant-ui complet (threads + transport) : impossible à
 * monter de façon fiable en jsdom sans réimplémenter le runtime — elle se valide
 * en app réelle (Task 8 Step 5 du plan : supprimer un fil pendant « réfléchit »
 * → le nouveau fil n'affiche pas de spinner fantôme).
 */
describe("AssistantErrorNotice", () => {
  it("affiche un role=alert avec le titre, le message et le conseil", () => {
    render(
      <AssistantErrorNotice
        error={JSON.stringify({ code: "model_missing", message: "x" })}
      />,
    );
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("La génération a échoué");
    expect(alert.textContent).toContain("Ouvrez Réglages › Modèle IA pour l'installer");
  });

  it("affiche le conseil adapté et jamais 'Ollama'", () => {
    render(<AssistantErrorNotice error={JSON.stringify({ code: "conversation_invalid", message: "x" })} />);
    expect(screen.getByText("Cliquez sur « Réessayer » ou ouvrez une nouvelle conversation.")).toBeTruthy();
    expect(screen.queryByText(/Ollama/)).toBeNull();
  });

  it("reste rendu sans erreur (repli sur l'erreur inconnue)", () => {
    render(<AssistantErrorNotice />);
    expect(screen.getByRole("alert").textContent).toContain("L'assistant n'a pas pu répondre.");
  });
});
