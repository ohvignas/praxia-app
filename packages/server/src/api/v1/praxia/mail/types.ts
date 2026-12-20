import { z } from "zod";

export const ImapConnectRequest = z.object({
  email: z.string().trim().email(),
  display_name: z.string().trim().max(120).nullish(),
  host: z.string().trim().min(1),
  port: z.number().int().positive(),
  secure: z.boolean(),
  user: z.string().trim().min(1),
  pass: z.string().min(1),
  smtpHost: z.string().trim().min(1),
  smtpPort: z.number().int().positive(),
});
export type ImapConnectBody = z.input<typeof ImapConnectRequest>;

export const MicrosoftConnectRequest = z.object({
  email: z.string().trim().email(),
  display_name: z.string().trim().max(120).nullish(),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number().int().nonnegative(),
});

export const GmailConnectRequest = z.object({
  email: z.string().trim().email(),
  display_name: z.string().trim().max(120).nullish(),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number().int().nonnegative(),
});

export const MailSendRequest = z.object({
  account_id: z.string().trim().min(1),
  to: z.array(z.string().email()).min(1),
  cc: z.array(z.string().email()).optional(),
  bcc: z.array(z.string().email()).optional(),
  subject: z.string().trim().min(1).max(998),
  text: z.string(),
  html: z.string().optional(),
  inReplyToRemoteId: z.string().optional(),
});

export const LinkThreadRequest = z.object({ case_id: z.string().trim().min(1).max(120).nullable() });
export const LinkThreadToClientRequest = z.object({ client_id: z.string().trim().min(1).max(120) });

export const DraftReplyRequest = z.object({ instruction: z.string().trim().max(2000).optional() });

export const AttachToCaseRequest = z.object({ case_id: z.string().trim().min(1) });

export interface MailAccountDto { id: string; provider: string; email: string; display_name: string | null; status: string; }
export interface MailFolderDto { id: string; remote_id: string; name: string; role: string; unread_count: number; message_count: number; }
export interface MailContactDto { name: string | null; email: string; }
export interface MailContactsResponse { data: MailContactDto[]; }
export interface MailThreadDto { id: string; subject: string; snippet: string | null; last_message_at: string; unread: boolean; has_attachments: boolean; case_id: string | null; client_id: string | null; from_name: string | null; from_addr: string | null; }
export interface MailAttachmentDto { id: string; filename: string; mime: string; size: number; content_id: string | null; }
export interface MailMessageDto { id: string; remote_id: string; from_name: string | null; from_addr: string; to_addrs: string[]; cc_addrs: string[]; date: string; body_html: string | null; body_text: string | null; seen: boolean; attachments: MailAttachmentDto[]; }
export interface MailAccountsResponse { data: MailAccountDto[]; }
export interface MailFoldersResponse { data: MailFolderDto[]; }
export interface MailThreadsResponse { data: MailThreadDto[]; }
export interface MailThreadDetailResponse { thread: MailThreadDto; messages: MailMessageDto[]; }
