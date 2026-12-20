export type FolderRole = "inbox" | "sent" | "drafts" | "archive" | "important" | "custom";

export interface RawFolder { remote_id: string; name: string; role: FolderRole; unread_count: number; }
export interface RawThread { remote_id: string; subject: string; snippet: string | null; last_message_at: string; unread: boolean; has_attachments: boolean; }
export interface RawAttachment {
  remote_id: string;
  filename: string;
  mime: string;
  size: number;
  /** Rempli quand le provider a déjà le contenu en main (IMAP) ; null sinon (Gmail/Graph = fetch à la demande). */
  content: Buffer | null;
}
export interface RawMessage {
  remote_id: string; from_name: string | null; from_addr: string;
  to_addrs: string[]; cc_addrs: string[]; date: string;
  body_html: string | null; body_text: string | null; seen: boolean; attachments: RawAttachment[];
}
export interface OutgoingMessage { to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string; html?: string; inReplyToRemoteId?: string; }

// Une instance = un compte déjà authentifié (credentials/tokens passés au
// constructeur de l'implémentation concrète).
export interface MailProvider {
  verify(): Promise<boolean>;
  listFolders(): Promise<RawFolder[]>;
  listThreads(args: { folderRemoteId: string; cursor: string | null }): Promise<RawThread[]>;
  getMessages(args: { threadRemoteId: string }): Promise<RawMessage[]>;
  send(msg: OutgoingMessage): Promise<void>;
  /** Télécharge le contenu d'une pièce jointe à la demande. */
  fetchAttachment(args: { messageRemoteId: string; attachmentRemoteId: string }): Promise<Buffer>;
}
