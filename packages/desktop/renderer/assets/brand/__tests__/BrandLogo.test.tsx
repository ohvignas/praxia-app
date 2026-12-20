// Logo de l'app = logo NOIR de la charte du site (03-charte/logo/logo-noir.svg) : carré arrondi, ¶ évidé, mot « Praxia ».
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { BrandLogo, PRAXIA_MARK_PATH } from "../BrandLogo";

afterEach(cleanup);

describe("BrandLogo", () => {
  it("variante complète : symbole et mot, nommée « Praxia », viewBox de la charte", () => {
    render(<BrandLogo />);
    const svg = screen.getByRole("img", { name: "Praxia" });
    expect(svg.getAttribute("viewBox")).toBe("0 0 185 64");
    expect(svg.querySelectorAll("path")).toHaveLength(2);
  });

  it("variante symbole : carré 32 × 32 seul", () => {
    render(<BrandLogo variant="mark" />);
    const svg = screen.getByRole("img", { name: "Praxia" });
    expect(svg.getAttribute("viewBox")).toBe("0 0 32 32");
    expect(svg.querySelectorAll("path")).toHaveLength(1);
  });

  it("couleur héritée (currentColor, jamais de hex) et ¶ évidé : suit le thème sombre", () => {
    const { container } = render(<BrandLogo />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("fill")).toBe("currentColor");
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,6}\b/i);
    const mark = svg.querySelector("path")!;
    expect(mark.getAttribute("fill-rule")).toBe("evenodd");
    expect(mark.getAttribute("d")).toContain("M14 6H23V26H20V9H17V26H14V16A5 5 0 0 1 14 6Z");
    expect(PRAXIA_MARK_PATH).toContain("M14 6H23V26H20V9H17V26H14V16A5 5 0 0 1 14 6Z");
    expect(svg.getAttribute("class")).toMatch(/text-foreground/);
  });

  it("décoratif à côté du mot « Praxia » écrit : caché aux lecteurs d'écran", () => {
    const { container } = render(<BrandLogo variant="mark" decorative />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.getAttribute("role")).toBeNull();
    expect(svg.getAttribute("aria-label")).toBeNull();
  });
});
