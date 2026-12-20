import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { ComposeSheet } from "../ComposeSheet";
import * as api from "@/lib/api/mail";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ComposeSheet", () => {
  it("envoie et notifie onSent", async () => {
    vi.spyOn(api, "sendMail").mockResolvedValue({ ok: true });
    const onSent = vi.fn();
    render(<ComposeSheet open accountId="a1" initial={{ to: ["x@y.fr"], subject: "RE: s" }} onClose={() => {}} onSent={onSent} />);
    fireEvent.change(screen.getByLabelText(/message/i), { target: { value: "Bonjour" } });
    fireEvent.click(screen.getByRole("button", { name: /envoyer/i }));
    await waitFor(() => expect(onSent).toHaveBeenCalled());
    expect(api.sendMail).toHaveBeenCalledWith(expect.objectContaining({ account_id: "a1", to: ["x@y.fr"], subject: "RE: s", text: "Bonjour" }));
  });
  it("désactive Envoyer si destinataire ou sujet vide", () => {
    render(<ComposeSheet open accountId="a1" initial={{ to: [], subject: "" }} onClose={() => {}} onSent={() => {}} />);
    const btn = screen.getByRole("button", { name: /envoyer/i }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });
});
