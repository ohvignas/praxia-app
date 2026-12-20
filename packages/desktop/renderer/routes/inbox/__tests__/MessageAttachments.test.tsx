import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MessageAttachments } from "../MessageAttachments";

const pj = { id: "a1", filename: "PV-cloture.pdf", mime: "application/pdf", size: 245760, content_id: null };
const inlineChart = {
  id: "a2",
  filename: "chart.png",
  mime: "image/png",
  size: 10240,
  content_id: "chart@mail",
};

describe("MessageAttachments", () => {
  afterEach(() => cleanup());

  it("affiche une PJ unique directement", () => {
    render(
      <MessageAttachments attachments={[pj]} attachStatus={{}} onAttachToCase={() => {}} />,
    );
    expect(screen.getByText("PV-cloture.pdf")).toBeTruthy();
  });

  it("replie les PJ multiples par défaut", () => {
    const many = Array.from({ length: 5 }, (_, i) => ({
      ...pj,
      id: `a${i}`,
      filename: `fichier-${i}.pdf`,
    }));
    render(
      <MessageAttachments attachments={many} attachStatus={{}} onAttachToCase={() => {}} />,
    );
    expect(screen.getByText(/5 pièces jointes/)).toBeTruthy();
    expect(screen.queryByText("fichier-0.pdf")).toBeNull();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByText("fichier-0.pdf")).toBeTruthy();
  });

  it("masque les images inline déjà dans le corps", () => {
    render(
      <MessageAttachments
        attachments={[inlineChart, pj]}
        attachStatus={{}}
        onAttachToCase={() => {}}
      />,
    );
    expect(screen.queryByText("chart.png")).toBeNull();
    expect(screen.getByText("PV-cloture.pdf")).toBeTruthy();
  });
});
