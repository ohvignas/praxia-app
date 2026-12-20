import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

vi.mock("@/lib/api/mail", () => ({
  draftReply: vi.fn(),
  sendMail: vi.fn(),
  getMailContacts: vi.fn().mockResolvedValue({ data: [] }),
}));
import { draftReply, sendMail } from "@/lib/api/mail";
import { ReplyComposer } from "../ReplyComposer";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ReplyComposer", () => {
  it("commande /ia → appelle draftReply et remplit le brouillon éditable", async () => {
    (draftReply as ReturnType<typeof vi.fn>).mockResolvedValue({ draft: "Bonjour, voici ma réponse." });
    render(<ReplyComposer threadId="t1" accountId="a1" to={["c@x.fr"]} subject="RE: X" onSent={() => {}} />);
    const ta = screen.getByLabelText(/répondre/i) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "/ia sois bref" } });
    fireEvent.click(screen.getByRole("button", { name: /générer/i }));
    await waitFor(() => expect(draftReply).toHaveBeenCalledWith("t1", "sois bref"));
    await waitFor(() =>
      expect((screen.getByLabelText(/répondre/i) as HTMLTextAreaElement).value).toContain("voici ma réponse"),
    );
  });

  it("Envoyer → appelle sendMail avec le texte saisi", async () => {
    (sendMail as ReturnType<typeof vi.fn>).mockResolvedValue({ ok: true });
    const onSent = vi.fn();
    render(<ReplyComposer threadId="t1" accountId="a1" to={["c@x.fr"]} subject="RE: X" onSent={onSent} />);
    const ta = screen.getByLabelText(/répondre/i) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "Ma réponse" } });
    fireEvent.click(screen.getByRole("button", { name: /envoyer/i }));
    await waitFor(() => expect(sendMail).toHaveBeenCalled());
    expect((sendMail as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toMatchObject({
      account_id: "a1",
      to: ["c@x.fr"],
      subject: "RE: X",
      text: "Ma réponse",
    });
    await waitFor(() => expect(onSent).toHaveBeenCalled());
  });

  it("Envoyer désactivé tant que le texte est une commande /ia", () => {
    render(<ReplyComposer threadId="t1" accountId="a1" to={["c@x.fr"]} subject="RE: X" onSent={() => {}} />);
    const ta = screen.getByLabelText(/répondre/i) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "/ia" } });
    expect((screen.getByRole("button", { name: /envoyer/i }) as HTMLButtonElement).disabled).toBe(true);
  });
});
