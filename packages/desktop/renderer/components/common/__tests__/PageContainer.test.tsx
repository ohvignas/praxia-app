import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { PageContainer } from "../PageContainer";

describe("PageContainer", () => {
  it("rend ses enfants", () => {
    render(<PageContainer><p>contenu</p></PageContainer>);
    expect(screen.getByText("contenu")).toBeTruthy();
  });

  it("applique les classes de conteneur standard", () => {
    render(<PageContainer><span>x</span></PageContainer>);
    const el = screen.getByText("x").parentElement as HTMLElement;
    expect(el.className).toContain("mx-auto");
    expect(el.className).toContain("max-w-[1200px]");
    expect(el.className).toContain("px-6");
    expect(el.className).toContain("py-6");
    expect(el.className).toContain("space-y-6");
  });

  it("fusionne une className supplémentaire", () => {
    render(<PageContainer className="space-y-5"><span>y</span></PageContainer>);
    const el = screen.getByText("y").parentElement as HTMLElement;
    expect(el.className).toContain("space-y-5");
  });

  it("transmet les props div arbitraires (ex. aria-busy)", () => {
    render(<PageContainer aria-busy="true"><span>z</span></PageContainer>);
    const el = screen.getByText("z").parentElement as HTMLElement;
    expect(el.getAttribute("aria-busy")).toBe("true");
  });
});
