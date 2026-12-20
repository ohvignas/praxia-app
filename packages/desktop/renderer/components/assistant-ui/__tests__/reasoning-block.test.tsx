import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { ReasoningBlock } from "../thread";

afterEach(() => cleanup());

describe("ReasoningBlock", () => {
  it("reste replié pendant le stream (live) — le texte n'est pas visible", () => {
    const { getByText, queryByText, container } = render(
      <ReasoningBlock text="Je lis la pièce 3" durationMs={null} live={true} />,
    );
    expect(getByText("Raisonnement en cours…")).toBeTruthy();
    expect(container.querySelector("details")?.open).toBe(false);
    expect(queryByText(/Réflexion durant/)).toBeNull();
  });

  it("se replie avec la durée quand le tour est fini (live=false)", () => {
    const { getByText, container } = render(
      <ReasoningBlock text="raisonnement complet" durationMs={6000} live={false} />,
    );
    expect(getByText(/Réflexion durant/)).toBeTruthy();
    expect(container.querySelector("details")?.open).toBe(false); // replié par défaut
  });

  it("ne rend rien si le texte est vide", () => {
    const { container } = render(<ReasoningBlock text="   " durationMs={null} live={true} />);
    expect(container.firstChild).toBeNull();
  });
});
