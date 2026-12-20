import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { Conversation } from "../Conversation";
import type { MailMessageDto, MailThreadDto } from "@/lib/api/mail";
import * as api from "@/lib/api/mail";

afterEach(() => cleanup());

const thread: MailThreadDto = { id: "t1", subject: "RE: Mémoire", snippet: null, last_message_at: "2026-05-30T10:14:00.000Z", unread: false, has_attachments: false, case_id: null, from_name: "Me Berger", from_addr: "a@x.fr" };
const cases = [{ id: "c1", reference: "DOSS-4521", client_name: "Rousseau" }];

describe("Conversation — lien dossier", () => {
  it("émet onLink avec l'id du dossier choisi", () => {
    const onLink = vi.fn();
    render(<Conversation thread={thread} messages={[]} loading={false} error={null} accountId={null} onReplySent={() => {}} cases={cases} onLink={onLink} />);
    const select = screen.getByLabelText(/lier à l'affaire/i);
    fireEvent.change(select, { target: { value: "c1" } });
    expect(onLink).toHaveBeenCalledWith("c1");
  });
  it("émet onLink(null) quand on délie", () => {
    const onLink = vi.fn();
    render(<Conversation thread={{ ...thread, case_id: "c1" }} messages={[]} loading={false} error={null} accountId={null} onReplySent={() => {}} cases={cases} onLink={onLink} />);
    const select = screen.getByLabelText(/lier à l'affaire/i);
    fireEvent.change(select, { target: { value: "" } });
    expect(onLink).toHaveBeenCalledWith(null);
  });
  it("rend le corps email dans une iframe sandbox avec CSP default-src none", () => {
    const msg = { id: "m1", remote_id: "rm1", from_name: "X", from_addr: "x@y.fr", to_addrs: [] as string[], cc_addrs: [] as string[], date: "2026-05-30T10:14:00.000Z", body_html: "<p>Bonjour</p>", body_text: null, seen: true, attachments: [] };
    render(<Conversation thread={thread} messages={[msg]} loading={false} error={null} accountId={null} onReplySent={() => {}} />);
    const iframe = document.querySelector('iframe[title="Corps de l\'email"]');
    expect(iframe).toBeTruthy();
    const srcdoc = iframe?.getAttribute("srcdoc") ?? "";
    expect(srcdoc).toContain("Content-Security-Policy");
    expect(srcdoc).toContain("default-src 'none'");
    expect(srcdoc).toContain("Bonjour");
  });
  it("affiche le composeur de réponse quand un compte est fourni", () => {
    const msg = { id: "m1", remote_id: "rm1", from_name: "X", from_addr: "x@y.fr", to_addrs: [] as string[], cc_addrs: [] as string[], date: "2026-05-30T10:14:00.000Z", body_html: "<p>Salut</p>", body_text: null, seen: true, attachments: [] };
    render(<Conversation thread={thread} messages={[msg]} loading={false} error={null} accountId="acc-1" onReplySent={() => {}} />);
    expect(screen.getByLabelText(/répondre/i)).toBeTruthy();
  });
});

function msgWithAttachments(attachments: MailMessageDto["attachments"]): MailMessageDto {
  return { id: "m1", remote_id: "rm1", from_name: "X", from_addr: "x@y.fr", to_addrs: [], cc_addrs: [], date: "2026-05-30T10:14:00.000Z", body_html: "<p>Bonjour</p>", body_text: null, seen: true, attachments };
}
const pj = { id: "a1", filename: "PV-cloture.pdf", mime: "application/pdf", size: 245760, content_id: null };

describe("Conversation — pièces jointes", () => {
  afterEach(() => vi.restoreAllMocks());

  it("affiche les chips de pièces jointes avec nom, taille lisible et bouton télécharger", () => {
    render(<Conversation thread={thread} messages={[msgWithAttachments([pj])]} loading={false} error={null} accountId={null} onReplySent={() => {}} />);
    expect(screen.getByText("PV-cloture.pdf")).toBeTruthy();
    expect(screen.getByText(/240\s?Ko/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /télécharger pv-cloture/i })).toBeTruthy();
  });

  it("aucune chip quand le message n'a pas de PJ", () => {
    render(<Conversation thread={thread} messages={[msgWithAttachments([])]} loading={false} error={null} accountId={null} onReplySent={() => {}} />);
    expect(screen.queryByText(/Ko/)).toBeNull();
    expect(screen.queryByRole("button", { name: /télécharger/i })).toBeNull();
  });

  it("verse une PJ au dossier choisi et affiche la confirmation", async () => {
    const spy = vi.spyOn(api, "attachToCase").mockResolvedValue({ ok: true, document_filename: "PV-cloture.pdf" });
    render(<Conversation thread={thread} messages={[msgWithAttachments([pj])]} loading={false} error={null} accountId={null} onReplySent={() => {}} cases={cases} onLink={() => {}} />);
    const select = screen.getByLabelText("Ajouter PV-cloture.pdf à une affaire");
    fireEvent.change(select, { target: { value: "c1" } });
    await waitFor(() => expect(spy).toHaveBeenCalledWith("a1", "c1"));
    await waitFor(() => expect(screen.getByText(/versée à l'affaire/i)).toBeTruthy());
  });

  it("affiche l'échec si le versement échoue", async () => {
    vi.spyOn(api, "attachToCase").mockRejectedValue(new Error("boom"));
    render(<Conversation thread={thread} messages={[msgWithAttachments([pj])]} loading={false} error={null} accountId={null} onReplySent={() => {}} cases={cases} onLink={() => {}} />);
    const select = screen.getByLabelText("Ajouter PV-cloture.pdf à une affaire");
    fireEvent.change(select, { target: { value: "c1" } });
    await waitFor(() => expect(screen.getByText(/échec du versement/i)).toBeTruthy());
  });
});
