import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MarkdownAnchor } from "../markdown-text";

const navigate = vi.fn();
vi.mock("react-router-dom", async () => ({
  ...(await vi.importActual<object>("react-router-dom")),
  useNavigate: () => navigate,
}));
// Surface assistant d'une affaire : le runtime fournit l'identifiant de l'affaire ouverte.
vi.mock("@/components/agent/PraxiaAgentRuntime", () => ({ useAgentScopeCaseId: () => "case-9" }));
vi.mock("@/lib/api/cases", () => ({
  listCaseDocuments: () => Promise.resolve({ data: [{ id: "d1", name: "lettre.txt" }] }),
}));

afterEach(cleanup);

describe("MarkdownAnchor dans l'assistant d'une affaire", () => {
  it("la pastille de pièce est cliquable et ouvre la pièce de l'affaire ouverte", async () => {
    render(
      <MemoryRouter>
        <MarkdownAnchor href="praxia-piece:lettre.txt">[Pièce: lettre.txt]</MarkdownAnchor>
      </MemoryRouter>,
    );
    const btn = screen.getByRole("button", { name: "Ouvrir la pièce lettre.txt" });
    await waitFor(() => expect(btn.getAttribute("aria-disabled")).toBeNull());
    fireEvent.click(btn);
    expect(navigate).toHaveBeenCalledWith("/cases/case-9/pieces/d1");
  });
});

describe("réponse de l'assistant : détection des références d'articles (même chaîne que l'écran)", () => {
  async function renderAnswer(text: string) {
    const { default: ReactMarkdown } = await import("react-markdown");
    const { ASSISTANT_REMARK_PLUGINS } = await import("../markdown-text");
    const { citationUrlTransform } = await import("@/components/citations/CitationLink");
    return render(
      <MemoryRouter>
        <ReactMarkdown remarkPlugins={ASSISTANT_REMARK_PLUGINS} urlTransform={citationUrlTransform} components={{ a: MarkdownAnchor }}>
          {text}
        </ReactMarkdown>
      </MemoryRouter>,
    );
  }

  it("« Code du travail, art. L1235-3 » : bouton qui ouvre seulement le code et l'article", async () => {
    navigate.mockClear();
    await renderAnswer("Monsieur Durand relève du Code du travail, art. L1235-3.");
    fireEvent.click(screen.getByRole("button", { name: /Ouvrir l'article/ }));
    expect(navigate).toHaveBeenCalledWith(`/library?article=${encodeURIComponent("article L1235-3 du Code du travail")}`);
  });

  it.each([
    "Le Code du travail protège Monsieur Durand contre ce licenciement article L1235-3",
    "l'emploi du salarié Martin art. L1235-3",
  ])("« %s » : aucun bouton", async (text) => {
    await renderAnswer(text);
    expect(screen.queryByRole("button", { name: /Ouvrir l'article/ })).toBeNull();
  });
});
