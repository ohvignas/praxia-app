import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { AppearanceSection } from "../AppearanceSection";

afterEach(cleanup);

describe("AppearanceSection", () => {
  it("ne propose que le thème : plus de densité ni de champs de texte sans effet", () => {
    render(
      <ThemeProvider>
        <AppearanceSection />
      </ThemeProvider>,
    );
    for (const name of ["Thème Clair", "Thème Sombre", "Thème Système"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.queryByText("Densité")).toBeNull();
    expect(screen.queryByText("Texte & langue")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });
});
