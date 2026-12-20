import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

type State = {
  threadListItem?: { id: string };
  thread: { isRunning: boolean; messages: Array<{ role: string; status?: unknown; metadata?: unknown }> };
};
let state: State = { thread: { isRunning: false, messages: [] } };
vi.mock("@assistant-ui/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@assistant-ui/react")>(); // eslint-disable-line @typescript-eslint/consistent-type-imports
  return { ...actual, useAuiState: (selector: (s: State) => unknown) => selector(state) };
});

import { ContextNotice, ThreadLiveStatus, readFinishNotice } from "../finish-notice";

afterEach(() => {
  cleanup();
  state = { thread: { isRunning: false, messages: [] } };
});

describe("readFinishNotice : motif de fin sous la réponse", () => {
  it("texte coupé par la limite de longueur (serveur)", () => {
    expect(readFinishNotice({ custom: { finishReason: "length" } }, { type: "complete" })).toBe(
      "Réponse coupée : la limite de longueur du modèle est atteinte. Demandez la suite si besoin.",
    );
  });
  it("filtre du fournisseur (serveur ou statut)", () => {
    const text = "Réponse interrompue par le filtre du modèle en ligne.";
    expect(readFinishNotice({ custom: { finishReason: "content-filter" } }, undefined)).toBe(text);
    expect(readFinishNotice(undefined, { type: "incomplete", reason: "content-filter" })).toBe(text);
  });
  it("arrêtée par « Arrêter »", () => {
    expect(readFinishNotice(undefined, { type: "incomplete", reason: "cancelled" })).toBe("Réponse arrêtée avant la fin.");
  });
  it("fin normale, en cours ou erreur (bandeau à part) : rien", () => {
    expect(readFinishNotice(undefined, { type: "complete" })).toBeNull();
    expect(readFinishNotice(undefined, { type: "running" })).toBeNull();
    expect(readFinishNotice(undefined, { type: "incomplete", reason: "error" })).toBeNull();
    expect(readFinishNotice({ custom: { finishReason: "stop" } }, undefined)).toBeNull();
  });
});

describe("ThreadLiveStatus : le fil annonce début et fin de réponse (aria-live)", () => {
  it("région polie ; rien au chargement d'un historique", () => {
    state = { thread: { isRunning: false, messages: [{ role: "assistant", status: { type: "complete" } }] } };
    render(<ThreadLiveStatus />);
    const region = screen.getByTestId("thread-live-status");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.getAttribute("aria-atomic")).toBe("true");
    expect(region.textContent).toBe("");
  });

  it("« Praxia rédige une réponse. » puis le motif de fin, ou « Réponse terminée. »", () => {
    state = { thread: { isRunning: true, messages: [{ role: "user" }, { role: "assistant", status: { type: "running" } }] } };
    const { rerender } = render(<ThreadLiveStatus />);
    expect(screen.getByTestId("thread-live-status").textContent).toBe("Praxia rédige une réponse.");
    state = {
      thread: {
        isRunning: false,
        messages: [{ role: "user" }, { role: "assistant", status: { type: "complete" }, metadata: { custom: { finishReason: "length" } } }],
      },
    };
    rerender(<ThreadLiveStatus />);
    expect(screen.getByTestId("thread-live-status").textContent).toBe(
      "Réponse coupée : la limite de longueur du modèle est atteinte. Demandez la suite si besoin.",
    );
    state = { thread: { isRunning: true, messages: [{ role: "assistant", status: { type: "running" } }] } };
    rerender(<ThreadLiveStatus />);
    state = { thread: { isRunning: false, messages: [{ role: "assistant", status: { type: "complete" } }] } };
    rerender(<ThreadLiveStatus />);
    expect(screen.getByTestId("thread-live-status").textContent).toBe("Réponse terminée.");
  });

  it("fin en erreur : « La réponse n'a pas abouti. »", () => {
    state = { thread: { isRunning: true, messages: [{ role: "assistant", status: { type: "running" } }] } };
    const { rerender } = render(<ThreadLiveStatus />);
    state = { thread: { isRunning: false, messages: [{ role: "assistant", status: { type: "incomplete", reason: "error" } }] } };
    rerender(<ThreadLiveStatus />);
    expect(screen.getByTestId("thread-live-status").textContent).toBe("La réponse n'a pas abouti.");
  });

  it("changement de fil pendant une rédaction : aucune annonce « Réponse terminée. » pour l'autre fil", () => {
    state = { threadListItem: { id: "a" }, thread: { isRunning: true, messages: [{ role: "user" }, { role: "assistant", status: { type: "running" } }] } };
    const { rerender } = render(<ThreadLiveStatus />);
    expect(screen.getByTestId("thread-live-status").textContent).toBe("Praxia rédige une réponse.");
    state = { threadListItem: { id: "b" }, thread: { isRunning: false, messages: [{ role: "user" }, { role: "assistant", status: { type: "complete" } }] } };
    rerender(<ThreadLiveStatus />);
    expect(screen.getByTestId("thread-live-status").textContent).toBe("");
  });
});

describe("messages anciens non pris en compte", () => {
  const metadata = { custom: { contextNotice: { omitted: 53, reason: "failed" } } };

  it("écrit sous la réponse ; rien sinon", () => {
    const { container, rerender } = render(<ContextNotice metadata={metadata} />);
    expect(container.textContent).toContain("ne tient pas compte des 53 messages les plus anciens : leur résumé a échoué");
    rerender(<ContextNotice metadata={{ custom: {} }} />);
    expect(container.textContent).toBe("");
  });

  it("annoncé aux lecteurs d'écran à la fin de la réponse", () => {
    state = { thread: { isRunning: true, messages: [{ role: "assistant", status: { type: "running" } }] } };
    const { rerender } = render(<ThreadLiveStatus />);
    state = { thread: { isRunning: false, messages: [{ role: "assistant", status: { type: "complete" }, metadata }] } };
    rerender(<ThreadLiveStatus />);
    expect(screen.getByTestId("thread-live-status").textContent).toMatch(/^Réponse terminée\. Cette réponse ne tient pas compte/);
  });
});
