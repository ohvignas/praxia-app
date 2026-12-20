import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { BlocksLibrary } from "../BlocksLibrary";
import { findBlock } from "@/lib/agents/blocks";

afterEach(cleanup);

describe("BlocksLibrary", () => {
  it("ne montre pas les blocs « Bientôt » ; un agent enregistré qui en contient un reste lisible", () => {
    render(<BlocksLibrary />);
    expect(screen.queryByText("Bientôt")).toBeNull();
    expect(screen.queryByText("Cour de cassation")).toBeNull();
    expect(screen.queryByText("Envoyer email")).toBeNull();
    expect(screen.getByText("Légifrance")).toBeTruthy();
    expect(findBlock("tool", "cassation")?.name).toBe("Cour de cassation");
  });

  it("vocabulaire : « Pour chaque affaire »", () => {
    render(<BlocksLibrary />);
    expect(screen.getByText("Pour chaque affaire")).toBeTruthy();
  });
});
