import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import type {
  MailProvider, RawFolder, RawThread, RawMessage, RawAttachment, OutgoingMessage, FolderRole,
} from "./provider.js";
import { sanitizeIncomingHtml } from "./sanitize.js";

export interface ImapConfig {
  host: string; port: number; secure: boolean;
  user: string; pass: string;
  smtpHost: string; smtpPort: number;
}

export function mapMailboxRole(specialUse?: string, path?: string): FolderRole {
  switch (specialUse) {
    case "\\Sent": return "sent";
    case "\\Drafts": return "drafts";
    case "\\Archive": return "archive";
    case "\\Important": return "important";
  }
  if (path && path.toUpperCase() === "INBOX") return "inbox";
  return "custom";
}

const INBOX = "INBOX";
const MAX_THREADS = 50; // Phase 1 : derniers N messages de l'inbox

export class ImapProvider implements MailProvider {
  constructor(private readonly cfg: ImapConfig) {}

  private newClient(): ImapFlow {
    return new ImapFlow({
      host: this.cfg.host, port: this.cfg.port, secure: this.cfg.secure,
      auth: { user: this.cfg.user, pass: this.cfg.pass },
      logger: false,
    });
  }

  async verify(): Promise<boolean> {
    const client = this.newClient();
    try { await client.connect(); await client.logout(); return true; }
    catch { return false; }
  }

  async listFolders(): Promise<RawFolder[]> {
    const client = this.newClient();
    await client.connect();
    try {
      const boxes = await client.list();
      const out: RawFolder[] = [];
      for (const b of boxes) {
        let unread = 0;
        try { const st = await client.status(b.path, { unseen: true }); unread = st.unseen ?? 0; } catch { /* some folders disallow status */ }
        out.push({ remote_id: b.path, name: b.name, role: mapMailboxRole(b.specialUse, b.path), unread_count: unread });
      }
      return out;
    } finally { await client.logout(); }
  }

  async listThreads(args: { folderRemoteId: string; cursor: string | null }): Promise<RawThread[]> {
    const client = this.newClient();
    await client.connect();
    const lock = await client.getMailboxLock(args.folderRemoteId);
    try {
      const status = await client.status(args.folderRemoteId, { messages: true });
      const total = status.messages ?? 0;
      if (total === 0) return [];
      const start = Math.max(1, total - MAX_THREADS + 1);
      const threads: RawThread[] = [];
      for await (const msg of client.fetch(`${start}:*`, { uid: true, envelope: true, flags: true, bodyStructure: true })) {
        const env = msg.envelope;
        threads.push({
          remote_id: String(msg.uid),
          subject: env?.subject ?? "(sans objet)",
          snippet: null,
          last_message_at: (env?.date ?? new Date()).toISOString(),
          unread: !(msg.flags?.has("\\Seen") ?? false),
          has_attachments: hasAttachments(msg.bodyStructure),
        });
      }
      return threads.reverse(); // plus récent d'abord
    } finally { lock.release(); await client.logout(); }
  }

  async getMessages(args: { threadRemoteId: string }): Promise<RawMessage[]> {
    const client = this.newClient();
    await client.connect();
    const lock = await client.getMailboxLock(INBOX); // Phase 1 : threads = inbox uniquement
    try {
      const uid = Number(args.threadRemoteId);
      const msg = await client.fetchOne(String(uid), { uid: true, source: true, flags: true }, { uid: true });
      if (!msg || !msg.source) return [];
      const parsed = await simpleParser(msg.source);
      const from = parsed.from?.value[0];
      const toList = addressList(parsed.to);
      const ccList = addressList(parsed.cc);
      const attachments: RawAttachment[] = parsed.attachments.map((a, i) => ({
        remote_id: `part-${i}`, // index stable dans le message parsé
        filename: a.filename ?? "piece-jointe", mime: a.contentType ?? "application/octet-stream",
        size: a.size ?? 0, content: a.content,
      }));
      return [{
        remote_id: String(uid),
        from_name: from?.name || null,
        from_addr: from?.address ?? "",
        to_addrs: toList, cc_addrs: ccList,
        date: (parsed.date ?? new Date()).toISOString(),
        body_html: parsed.html ? sanitizeIncomingHtml(parsed.html) : null,
        body_text: parsed.text ?? null,
        seen: msg.flags?.has("\\Seen") ?? false,
        attachments,
      }];
    } finally { lock.release(); await client.logout(); }
  }

  async fetchAttachment(args: { messageRemoteId: string; attachmentRemoteId: string }): Promise<Buffer> {
    // IMAP : mailparser fournit déjà le contenu — on re-télécharge le message et on retrouve la part.
    const messages = await this.getMessages({ threadRemoteId: args.messageRemoteId });
    const att = messages[0]?.attachments.find((a) => a.remote_id === args.attachmentRemoteId);
    if (!att?.content) throw new Error("Pièce jointe introuvable sur le serveur IMAP.");
    return att.content;
  }

  async send(msg: OutgoingMessage): Promise<void> {
    const transport = nodemailer.createTransport({
      host: this.cfg.smtpHost, port: this.cfg.smtpPort, secure: this.cfg.smtpPort === 465,
      auth: { user: this.cfg.user, pass: this.cfg.pass },
    });
    await transport.sendMail({
      from: this.cfg.user, to: msg.to, cc: msg.cc, bcc: msg.bcc,
      subject: msg.subject, text: msg.text, html: msg.html,
    });
  }
}

function addressList(addr: unknown): string[] {
  // parsed.to/.cc may be an AddressObject or AddressObject[] from mailparser
  if (!addr) return [];
  const objs = Array.isArray(addr) ? addr : [addr];
  const out: string[] = [];
  for (const o of objs as Array<{ value?: Array<{ address?: string }> }>) {
    for (const v of o.value ?? []) if (v.address) out.push(v.address);
  }
  return out;
}

function hasAttachments(bodyStructure: unknown): boolean {
  // Heuristique : présence d'une partie disposition=attachment dans le bodyStructure imapflow.
  const s = JSON.stringify(bodyStructure ?? {});
  return /"disposition"\s*:\s*"attachment"/i.test(s);
}
