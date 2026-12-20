import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DocReaderRail } from "../DocReaderRail";

afterEach(cleanup);

describe("DocReaderRail", () => {
  it("pas de bouton de recherche inactif annoncé « à venir »", () => {
    render(
      <MemoryRouter>
        <DocReaderRail pieces={[]} caseId="c1" activeDocId="" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: "Rechercher une pièce" })).toBeNull();
    expect(screen.queryByTitle(/à venir/)).toBeNull();
  });
});
