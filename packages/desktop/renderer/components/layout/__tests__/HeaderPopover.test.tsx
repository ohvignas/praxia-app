import { describe, it, expect, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HeaderPopover } from "../HeaderPopover";

afterEach(() => cleanup());

const open = (props: { widthClassName?: string }) => {
  const r = render(
    <MemoryRouter>
      <HeaderPopover label="Test" trigger={() => <span>t</span>} {...props}>
        <p>contenu</p>
      </HeaderPopover>
    </MemoryRouter>,
  );
  fireEvent.click(r.getByLabelText("Test"));
  return r.getByRole("dialog");
};

describe("HeaderPopover", () => {
  it("garde la largeur par défaut w-64", () => {
    expect(open({}).className).toContain("w-64");
  });
  it("accepte une largeur personnalisée (w-80 pour les notifications)", () => {
    const dialog = open({ widthClassName: "w-80" });
    expect(dialog.className).toContain("w-80");
    expect(dialog.className).not.toContain("w-64");
  });
});
