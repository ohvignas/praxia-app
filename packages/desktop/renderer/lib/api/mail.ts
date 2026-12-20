import { apiFetch, ApiError, resolveBridge } from "./client";

export interface MailAccountDto { id: string; provider: string; email: string; display_name: string | null; status: string; }
export interface MailFolderDto { id: string; remote_id: string; name: string; role: string; unread_count: number; message_count: number; }
export interface MailThreadDto { id: string; subject: string; snippet: string | null; last_message_at: string; unread: boolean; has_attachments: boolean; case_id: string | null; from_name: string | null; from_addr: string | null; }
export interface MailAttachmentDto { id: string; filename: string; mime: string; size: number; content_id: string | null; }
export interface MailMessageDto { id: string; remote_id: string; from_name: string | null; from_addr: string; to_addrs: string[]; cc_addrs: string[]; date: string; body_html: string | null; body_text: string | null; seen: boolean; attachments: MailAttachmentDto[]; }
export interface MailContactDto { name: string | null; email: string; }

export interface ImapConnectInput { email: string; display_name?: string | null; host: string; port: number; secure: boolean; user: string; pass: string; smtpHost: string; smtpPort: number; }
export interface MicrosoftConnectInput { email: string; display_name?: string | null; accessToken: string; refreshToken: string; expiresAt: number; }
export interface GmailConnectInput { email: string; display_name?: string | null; accessToken: string; refreshToken: string; expiresAt: number; }

export const listMailAccounts = () => apiFetch<{ data: MailAccountDto[] }>("/v1/mail/accounts");
export const connectImap = (input: ImapConnectInput) => apiFetch<MailAccountDto>("/v1/mail/accounts/imap", { method: "POST", body: JSON.stringify(input) });
export const connectMicrosoft = (input: MicrosoftConnectInput) => apiFetch<MailAccountDto>("/v1/mail/accounts/microsoft", { method: "POST", body: JSON.stringify(input) });
export const connectGmail = (input: GmailConnectInput) => apiFetch<MailAccountDto>("/v1/mail/accounts/gmail", { method: "POST", body: JSON.stringify(input) });
// OAuth Microsoft (flux web backend) : le backend orchestre le PKCE et renvoie l'URL Microsoft.
export const getMicrosoftOAuthConfigured = () => apiFetch<{ configured: boolean }>("/v1/mail/oauth/microsoft/configured");
export const startMicrosoftOAuth = () => apiFetch<{ url: string }>("/v1/mail/oauth/microsoft/start");
export const getGoogleOAuthConfigured = () => apiFetch<{ configured: boolean }>("/v1/mail/oauth/google/configured");
export const startGoogleOAuth = () => apiFetch<{ url: string }>("/v1/mail/oauth/google/start");
export const disconnectAccount = (id: string) => apiFetch<{ ok: true }>(`/v1/mail/accounts/${id}`, { method: "DELETE" });
export const syncAccount = (id: string) => apiFetch<{ ok: true }>(`/v1/mail/accounts/${id}/sync`, { method: "POST" });
export const listFolders = (id: string) => apiFetch<{ data: MailFolderDto[] }>(`/v1/mail/accounts/${id}/folders`);
export const listThreads = (accountId: string, folderId: string) => apiFetch<{ data: MailThreadDto[] }>(`/v1/mail/folders/${folderId}/threads?account_id=${encodeURIComponent(accountId)}`);
export const getThread = (id: string) => apiFetch<{ thread: MailThreadDto; messages: MailMessageDto[] }>(`/v1/mail/threads/${id}`);
export const markThreadSeen = (id: string) => apiFetch<{ ok: true }>(`/v1/mail/threads/${id}/seen`, { method: "POST" });
export const sendMail = (input: { account_id: string; to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string; html?: string; inReplyToRemoteId?: string }) => apiFetch<{ ok: true }>("/v1/mail/send", { method: "POST", body: JSON.stringify(input) });
export const linkThreadToCase = (threadId: string, caseId: string | null) => apiFetch<{ ok: true }>(`/v1/mail/threads/${threadId}/link`, { method: "POST", body: JSON.stringify({ case_id: caseId }) });
export const listThreadsByCase = (caseId: string) =>
  apiFetch<{ data: MailThreadDto[] }>(`/v1/mail/cases/${caseId}/threads`);
export const listThreadsByClient = (clientId: string) =>
  apiFetch<{ data: MailThreadDto[] }>(`/v1/mail/clients/${clientId}/threads`);
export const summarizeThread = (threadId: string) => apiFetch<{ summary: string }>(`/v1/mail/threads/${threadId}/summarize`, { method: "POST" });
export const draftReply = (threadId: string, instruction?: string) => apiFetch<{ draft: string }>(`/v1/mail/threads/${threadId}/draft-reply`, { method: "POST", body: JSON.stringify({ instruction }) });
export const getMailContacts = () => apiFetch<{ data: MailContactDto[] }>("/v1/mail/contacts");

/** Récupère le blob d'une pièce jointe (images inline cid:, prévisualisation). */
export async function fetchAttachmentBlob(att: MailAttachmentDto): Promise<Blob> {
  const { baseUrl, token } = await resolveBridge();
  const res = await fetch(`${baseUrl}/v1/mail/attachments/${att.id}/content`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${res.statusText}`);
  return res.blob();
}

/** Télécharge une pièce jointe et déclenche l'enregistrement côté navigateur.
 *  Fetch avec le header bearer (même base URL/token qu'apiFetch) : le jeton ne
 *  transite jamais dans une URL. */
export async function downloadAttachment(att: MailAttachmentDto): Promise<void> {
  const { baseUrl, token } = await resolveBridge();
  const res = await fetch(`${baseUrl}/v1/mail/attachments/${att.id}/content`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${res.statusText}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = att.filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Verse une pièce jointe dans un dossier client (ingestion comme pièce). */
export const attachToCase = (attachmentId: string, caseId: string) =>
  apiFetch<{ ok: true; document_filename: string }>(`/v1/mail/attachments/${attachmentId}/attach-to-case`, { method: "POST", body: JSON.stringify({ case_id: caseId }) });
// Recherche plein-texte (expéditeur, sujet, contenu) avec filtres optionnels.
export const searchMailThreads = (params: { q: string; accountId?: string; unread?: boolean; caseId?: string }) => {
  const qs = new URLSearchParams({ q: params.q });
  if (params.accountId) qs.set("account_id", params.accountId);
  if (params.unread) qs.set("unread", "1");
  if (params.caseId) qs.set("case_id", params.caseId);
  return apiFetch<{ data: MailThreadDto[] }>(`/v1/mail/search?${qs.toString()}`);
};
