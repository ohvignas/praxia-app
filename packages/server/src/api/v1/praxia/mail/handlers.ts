// Handlers mail (comptes IMAP du cabinet) : connect / list / disconnect / sync.
import {
  authenticate, praxiaError, requireHostIdentity,
  type PraxiaHandlerContext, type PraxiaOutcome, type MailStoreApi,
} from "../context.js";
import {
  ImapConnectRequest, MicrosoftConnectRequest, GmailConnectRequest, MailSendRequest, LinkThreadRequest, LinkThreadToClientRequest, DraftReplyRequest,
  AttachToCaseRequest,
  type MailAccountDto, type MailAccountsResponse,
  type MailFoldersResponse, type MailThreadsResponse,
  type MailThreadDetailResponse, type MailMessageDto,
  type MailContactsResponse,
} from "./types.js";
import { handleUploadCaseDocument, type CaseDocumentHandlerOptions } from "../cases/handlers.js";
import type { MailProvider, OutgoingMessage } from "../../../../email/provider.js";
import { syncAccount } from "../../../../email/sync-engine.js";
import type { OllamaMessage } from "@praxia/model-selector";
import type { MailThread } from "../../../../persistence/mail-store.js";

function toAccountDto(a: { id: string; provider: string; email: string; display_name: string | null; status: string }): MailAccountDto {
  return { id: a.id, provider: a.provider, email: a.email, display_name: a.display_name, status: a.status };
}

// Tri chronologique descendant robuste : les dates legacy en base peuvent être
// du RFC822 (avant normalisation ISO) — Date.parse gère les deux formats.
function sortThreadsByDateDesc<T extends { last_message_at: string }>(threads: T[]): T[] {
  const ts = (s: string): number => { const t = Date.parse(s); return Number.isNaN(t) ? 0 : t; };
  return threads.sort((a, b) => ts(b.last_message_at) - ts(a.last_message_at));
}

/**
 * Sync initiale en arrière-plan dès la création d'un compte : la boîte est déjà
 * remplie quand l'utilisateur ouvre Messages, sans attendre l'auto-sync (5 min)
 * ni un clic « Sync ». Fire-and-forget : ne bloque pas la réponse de connexion ;
 * un échec ici est silencieux (l'auto-sync posera needs_reauth si besoin).
 */
export function kickoffInitialSync(
  ctx: PraxiaHandlerContext, provider: MailProvider, accountId: string, cabinetId: string,
): void {
  if (!ctx.mail) return;
  void syncAccount({ store: ctx.mail, provider, accountId, cabinet_id: cabinetId }).catch(() => {});
}

export async function handleListAccounts(
  bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MailAccountsResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const data = ctx.mail.listAccounts({ cabinet_id: identity.cabinetId }).map(toAccountDto);
  return { ok: true, status: 200, body: { data } };
}

export async function handleConnectImap(
  rawBody: unknown, bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MailAccountDto>> {
  // Comptes mail du cabinet : poste hôte uniquement (jamais un poste Link).
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  if (!ctx.mailProviderFactory) return praxiaError(500, "api_error", "Mail provider factory unavailable");
  const parsed = ImapConnectRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const d = parsed.data;
  const authBlob = JSON.stringify({ host: d.host, port: d.port, secure: d.secure, user: d.user, pass: d.pass, smtpHost: d.smtpHost, smtpPort: d.smtpPort });
  const provider = ctx.mailProviderFactory("imap", authBlob);
  let ok = false;
  try { ok = await provider.verify(); } catch { ok = false; }
  if (!ok) return praxiaError(400, "invalid_request_error", "Connexion IMAP refusée (vérifiez identifiants/serveur).");
  const acc = ctx.mail.createAccount({ cabinet_id: identity.cabinetId, provider: "imap", email: d.email, display_name: d.display_name ?? null, auth_blob: authBlob });
  kickoffInitialSync(ctx, provider, acc.id, identity.cabinetId);
  return { ok: true, status: 201, body: toAccountDto(acc) };
}

export async function handleConnectMicrosoft(
  rawBody: unknown, bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MailAccountDto>> {
  // Comptes mail du cabinet : poste hôte uniquement (jamais un poste Link).
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  if (!ctx.mailProviderFactory) return praxiaError(500, "api_error", "Mail provider factory unavailable");
  const parsed = MicrosoftConnectRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const d = parsed.data;
  const authBlob = JSON.stringify({ accessToken: d.accessToken, refreshToken: d.refreshToken, expiresAt: d.expiresAt });
  const provider = ctx.mailProviderFactory("microsoft", authBlob);
  let ok = false;
  try { ok = await provider.verify(); } catch { ok = false; }
  if (!ok) return praxiaError(400, "invalid_request_error", "Connexion Microsoft refusée (token invalide).");
  const acc = ctx.mail.createAccount({ cabinet_id: identity.cabinetId, provider: "microsoft", email: d.email, display_name: d.display_name ?? null, auth_blob: authBlob });
  kickoffInitialSync(ctx, provider, acc.id, identity.cabinetId);
  return { ok: true, status: 201, body: toAccountDto(acc) };
}

export async function handleConnectGmail(
  rawBody: unknown, bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MailAccountDto>> {
  // Comptes mail du cabinet : poste hôte uniquement (jamais un poste Link).
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  if (!ctx.mailProviderFactory) return praxiaError(500, "api_error", "Mail provider factory unavailable");
  const parsed = GmailConnectRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const d = parsed.data;
  const authBlob = JSON.stringify({ accessToken: d.accessToken, refreshToken: d.refreshToken, expiresAt: d.expiresAt });
  const provider = ctx.mailProviderFactory("gmail", authBlob);
  let ok = false;
  try { ok = await provider.verify(); } catch { ok = false; }
  if (!ok) return praxiaError(400, "invalid_request_error", "Connexion Gmail refusée (token invalide).");
  const acc = ctx.mail.createAccount({ cabinet_id: identity.cabinetId, provider: "gmail", email: d.email, display_name: d.display_name ?? null, auth_blob: authBlob });
  kickoffInitialSync(ctx, provider, acc.id, identity.cabinetId);
  return { ok: true, status: 201, body: toAccountDto(acc) };
}

export async function handleDisconnectAccount(
  accountId: string, bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ ok: true }>> {
  // Comptes mail du cabinet : poste hôte uniquement (jamais un poste Link).
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const removed = ctx.mail.deleteAccount({ id: accountId, cabinet_id: identity.cabinetId });
  if (!removed) return praxiaError(404, "invalid_request_error", "Compte introuvable.");
  return { ok: true, status: 200, body: { ok: true } };
}

export async function handleSyncAccount(
  accountId: string, bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ ok: true; counts: { folders: number; threads: number; messages: number } }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  if (!ctx.mailProviderFactory) return praxiaError(500, "api_error", "Mail provider factory unavailable");
  const account = ctx.mail.listAccounts({ cabinet_id: identity.cabinetId }).find((a) => a.id === accountId);
  const authBlob = ctx.mail.getAccountAuth({ id: accountId, cabinet_id: identity.cabinetId });
  if (!account || !authBlob) return praxiaError(404, "invalid_request_error", "Compte introuvable.");
  const provider = ctx.mailProviderFactory(account.provider, authBlob);
  try {
    const counts = await syncAccount({ store: ctx.mail, provider, accountId, cabinet_id: identity.cabinetId });
    return { ok: true, status: 200, body: { ok: true, counts } };
  } catch {
    ctx.mail.updateAccountStatus({ id: accountId, cabinet_id: identity.cabinetId, status: "needs_reauth" });
    if (ctx.notifications) {
      const day = new Date().toISOString().slice(0, 10);
      ctx.notifications.create({
        cabinet_id: identity.cabinetId,
        type: "sync_error",
        severity: "warning",
        title: "Synchronisation email échouée",
        body: "La reconnexion est requise pour ce compte de messagerie.",
        related_entity_type: "mail_account",
        related_entity_id: accountId,
        action_url: "#/messages",
        dedup_key: `sync_error:${accountId}:${day}`,
      });
    }
    return praxiaError(500, "api_error", "Reconnexion requise — la synchronisation a échoué.");
  }
}

export async function handleListFolders(accountId: string, bearer: string | null, ctx: PraxiaHandlerContext): Promise<PraxiaOutcome<MailFoldersResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const owns = ctx.mail.listAccounts({ cabinet_id: identity.cabinetId }).some((a) => a.id === accountId);
  if (!owns) return praxiaError(404, "invalid_request_error", "Compte introuvable.");
  const data = ctx.mail.listFolders({ account_id: accountId }).map((f) => ({ id: f.id, remote_id: f.remote_id, name: f.name, role: f.role, unread_count: f.unread_count, message_count: f.message_count }));
  return { ok: true, status: 200, body: { data } };
}

/** Construit le DTO d'un thread en enrichissant from_name/from_addr depuis le 1er message. */
function threadToDto(mail: MailStoreApi, t: MailThread) {
  const first = mail.listMessages({ thread_id: t.id, account_id: t.account_id })[0];
  return { id: t.id, subject: t.subject, snippet: t.snippet, last_message_at: t.last_message_at, unread: t.unread, has_attachments: t.has_attachments, case_id: t.case_id, client_id: t.client_id, from_name: first?.from_name ?? null, from_addr: first?.from_addr ?? null };
}

export async function handleListThreads(accountId: string, folderId: string, bearer: string | null, ctx: PraxiaHandlerContext): Promise<PraxiaOutcome<MailThreadsResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const mail = ctx.mail;
  const owns = mail.listAccounts({ cabinet_id: identity.cabinetId }).some((a) => a.id === accountId);
  if (!owns) return praxiaError(404, "invalid_request_error", "Compte introuvable.");
  const data = mail.listThreads({ account_id: accountId, folder_id: folderId }).map((t) => threadToDto(mail, t));
  sortThreadsByDateDesc(data);
  return { ok: true, status: 200, body: { data } };
}

export async function handleGetThread(threadId: string, bearer: string | null, ctx: PraxiaHandlerContext): Promise<PraxiaOutcome<MailThreadDetailResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const mail = ctx.mail;
  const thread = mail.getThread({ id: threadId, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "invalid_request_error", "Conversation introuvable.");
  mail.markThreadSeen({ id: threadId, account_id: thread.account_id });
  const messages: MailMessageDto[] = mail.listMessages({ thread_id: threadId, account_id: thread.account_id }).map((m) => ({ id: m.id, remote_id: m.remote_id, from_name: m.from_name, from_addr: m.from_addr, to_addrs: m.to_addrs, cc_addrs: m.cc_addrs, date: m.date, body_html: m.body_html, body_text: m.body_text, seen: m.seen, attachments: mail.listAttachments({ message_id: m.id }).map((a) => ({ id: a.id, filename: a.filename, mime: a.mime, size: a.size, content_id: a.content_id ?? null })) }));
  const first = messages[0];
  return {
    ok: true, status: 200,
    body: {
      thread: { id: thread.id, subject: thread.subject, snippet: thread.snippet, last_message_at: thread.last_message_at, unread: false, has_attachments: thread.has_attachments, case_id: thread.case_id, client_id: thread.client_id, from_name: first?.from_name ?? null, from_addr: first?.from_addr ?? null },
      messages,
    },
  };
}

/**
 * Téléchargement d'une pièce jointe : cache-or-fetch.
 * Le contenu est servi depuis la base chiffrée s'il y est déjà ; sinon on le
 * récupère chez le provider puis on le met en cache (BLOB chiffré par SQLCipher).
 * Un échec de mise en cache (PJ > 50 Mo) n'est pas un échec de téléchargement.
 */
export async function handleGetAttachmentContent(
  attachmentId: string, bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ filename: string; mime: string; content: Buffer }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  if (!ctx.mailProviderFactory) return praxiaError(500, "api_error", "Mail provider factory unavailable");
  const att = ctx.mail.getAttachment({ id: attachmentId, cabinet_id: identity.cabinetId });
  if (!att) return praxiaError(404, "invalid_request_error", "Pièce jointe introuvable.");
  if (att.content) return { ok: true, status: 200, body: { filename: att.filename, mime: att.mime, content: att.content } };
  const account = ctx.mail.listAccounts({ cabinet_id: identity.cabinetId }).find((a) => a.id === att.account_id);
  const authBlob = ctx.mail.getAccountAuth({ id: att.account_id, cabinet_id: identity.cabinetId });
  if (!account || !authBlob) return praxiaError(404, "invalid_request_error", "Compte introuvable.");
  const provider = ctx.mailProviderFactory(account.provider, authBlob);
  try {
    const content = await provider.fetchAttachment({ messageRemoteId: att.message_remote_id, attachmentRemoteId: att.remote_id });
    try { ctx.mail.setAttachmentContent({ id: att.id, content }); } catch { /* > 50 Mo : on sert sans cacher */ }
    return { ok: true, status: 200, body: { filename: att.filename, mime: att.mime, content } };
  } catch {
    return praxiaError(500, "api_error", "Téléchargement de la pièce jointe impossible (reconnectez le compte si le problème persiste).");
  }
}

/**
 * Versement d'une pièce jointe email au dossier d'un client : on télécharge la
 * PJ par le même chemin sécurisé que l'endpoint de téléchargement (auth + IDOR
 * + cache-or-fetch), puis on la verse via le pipeline pièces existant (scan
 * magic-bytes + cap taille + vault chiffré + ingestion RAG). Aucun nouveau
 * chemin d'écriture disque n'est introduit ici.
 */
export async function handleAttachToCase(
  attachmentId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  caseDocOptions: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<{ ok: true; document_filename: string }>> {
  const parsed = AttachToCaseRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const dl = await handleGetAttachmentContent(attachmentId, bearer, ctx);
  if (!dl.ok) return dl;
  const up = await handleUploadCaseDocument(parsed.data.case_id, dl.body.content, dl.body.filename, bearer, ctx, caseDocOptions);
  if (!up.ok) return up;
  return { ok: true, status: 200, body: { ok: true, document_filename: dl.body.filename } };
}

export async function handleSendMail(rawBody: unknown, bearer: string | null, ctx: PraxiaHandlerContext): Promise<PraxiaOutcome<{ ok: true }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  if (!ctx.mailProviderFactory) return praxiaError(500, "api_error", "Mail provider factory unavailable");
  const parsed = MailSendRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const body = parsed.data;
  const account = ctx.mail.listAccounts({ cabinet_id: identity.cabinetId }).find((a) => a.id === body.account_id);
  const authBlob = ctx.mail.getAccountAuth({ id: body.account_id, cabinet_id: identity.cabinetId });
  if (!account || !authBlob) return praxiaError(404, "invalid_request_error", "Compte introuvable.");
  const provider = ctx.mailProviderFactory(account.provider, authBlob);
  const outgoing: OutgoingMessage = {
    to: body.to,
    subject: body.subject,
    text: body.text,
    ...(body.cc !== undefined ? { cc: body.cc } : {}),
    ...(body.bcc !== undefined ? { bcc: body.bcc } : {}),
    ...(body.html !== undefined ? { html: body.html } : {}),
    ...(body.inReplyToRemoteId !== undefined ? { inReplyToRemoteId: body.inReplyToRemoteId } : {}),
  };
  await provider.send(outgoing);
  return { ok: true, status: 200, body: { ok: true } };
}

export async function handleLinkThreadToCase(threadId: string, rawBody: unknown, bearer: string | null, ctx: PraxiaHandlerContext): Promise<PraxiaOutcome<{ ok: true }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const parsed = LinkThreadRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const thread = ctx.mail.getThread({ id: threadId, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "invalid_request_error", "Conversation introuvable.");
  const caseId = parsed.data.case_id;
  if (caseId !== null) {
    const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
    if (!found) return praxiaError(404, "invalid_request_error", "Dossier introuvable.");
    const caseClientId = (found as { client_id?: string | null }).client_id ?? null;
    if (thread.client_id && caseClientId && thread.client_id !== caseClientId) {
      return praxiaError(400, "invalid_request_error", "Le dossier appartient à un autre client.");
    }
    if (!thread.client_id && caseClientId) {
      ctx.mail.linkThreadToClient({ id: threadId, account_id: thread.account_id, client_id: caseClientId });
    }
  }
  ctx.mail.linkThreadToCase({ id: threadId, account_id: thread.account_id, case_id: caseId });
  return { ok: true, status: 200, body: { ok: true } };
}

export async function handleLinkThreadToClient(
  threadId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ ok: true }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const parsed = LinkThreadToClientRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const thread = ctx.mail.getThread({ id: threadId, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "invalid_request_error", "Conversation introuvable.");
  if (!ctx.clients?.get) {
    return praxiaError(500, "api_error", "Client store unavailable (encrypted database not mounted)");
  }
  const client = ctx.clients.get({ id: parsed.data.client_id, cabinet_id: identity.cabinetId });
  if (!client) return praxiaError(404, "invalid_request_error", "Client introuvable.");
  ctx.mail.linkThreadToClient({ id: threadId, account_id: thread.account_id, client_id: parsed.data.client_id });
  return { ok: true, status: 200, body: { ok: true } };
}

export async function handleListThreadsByClient(
  clientId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MailThreadsResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const mail = ctx.mail;
  const data = mail.listThreadsByClient({ cabinet_id: identity.cabinetId, client_id: clientId }).map((t) => threadToDto(mail, t));
  sortThreadsByDateDesc(data);
  return { ok: true, status: 200, body: { data } };
}

export async function handleListThreadsByCase(caseId: string, bearer: string | null, ctx: PraxiaHandlerContext): Promise<PraxiaOutcome<MailThreadsResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const mail = ctx.mail;
  const data = mail.listThreadsByCase({ cabinet_id: identity.cabinetId, case_id: caseId }).map((t) => threadToDto(mail, t));
  sortThreadsByDateDesc(data);
  return { ok: true, status: 200, body: { data } };
}

// IA "Alia" : résumé de fil + brouillon de réponse via le LLM LOCAL (Ollama).
// Confidentialité : le transcript du fil est envoyé au seul LLM local de la machine —
// aucune donnée email ne quitte le poste.
function threadTranscript(subject: string, messages: Array<{ from_name: string | null; from_addr: string; date: string; body_text: string | null }>): string {
  const parts = messages.map((m) => `De: ${m.from_name ?? m.from_addr} <${m.from_addr}> (${m.date})\n${m.body_text ?? "(corps non disponible en texte)"}`);
  return `Sujet: ${subject}\n\n${parts.join("\n\n---\n\n")}`;
}

export async function handleSummarizeThread(threadId: string, bearer: string | null, ctx: PraxiaHandlerContext): Promise<PraxiaOutcome<{ summary: string }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  if (!ctx.llm) return praxiaError(500, "api_error", "Assistant IA indisponible (LLM local non configuré).");
  const thread = ctx.mail.getThread({ id: threadId, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "invalid_request_error", "Conversation introuvable.");
  const messages = ctx.mail.listMessages({ thread_id: threadId, account_id: thread.account_id });
  const transcript = threadTranscript(thread.subject, messages);
  const chatMessages: OllamaMessage[] = [
    { role: "system", content: "Tu es Alia, assistante juridique d'un cabinet d'avocats. Résume ce fil d'emails en français, de façon concise et factuelle. N'invente rien ; si une information manque, dis-le." },
    { role: "user", content: transcript },
  ];
  // R-OM5 : résumé et brouillon suivent le moteur du chat (en ligne si le cabinet l'a activé).
  const res = await (ctx.chatLlm ?? ctx.llm).chat({ model: "local", messages: chatMessages });
  return { ok: true, status: 200, body: { summary: res.message.content } };
}

export async function handleDraftReply(threadId: string, rawBody: unknown, bearer: string | null, ctx: PraxiaHandlerContext): Promise<PraxiaOutcome<{ draft: string }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  if (!ctx.llm) return praxiaError(500, "api_error", "Assistant IA indisponible (LLM local non configuré).");
  const parsed = DraftReplyRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const thread = ctx.mail.getThread({ id: threadId, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "invalid_request_error", "Conversation introuvable.");
  const messages = ctx.mail.listMessages({ thread_id: threadId, account_id: thread.account_id });
  const transcript = threadTranscript(thread.subject, messages);
  const instruction = parsed.data.instruction ?? "Rédige une réponse professionnelle et courtoise.";
  const chatMessages: OllamaMessage[] = [
    { role: "system", content: "Tu es Alia, assistante juridique. Rédige le CORPS d'une réponse email en français, professionnel et courtois, prêt à être envoyé après relecture. Réponds UNIQUEMENT avec le texte du message : commence directement par la formule d'appel (ex. « Bonjour, ») et termine par une formule de politesse. N'ajoute PAS d'objet, PAS de balises markdown, PAS de mention « brouillon » ni aucun commentaire méta. N'invente aucun fait." },
    { role: "user", content: `${transcript}\n\nConsigne: ${instruction}` },
  ];
  // R-OM5 : résumé et brouillon suivent le moteur du chat (en ligne si le cabinet l'a activé).
  const res = await (ctx.chatLlm ?? ctx.llm).chat({ model: "local", messages: chatMessages });
  return { ok: true, status: 200, body: { draft: res.message.content } };
}

export async function handleMarkThreadSeen(threadId: string, bearer: string | null, ctx: PraxiaHandlerContext): Promise<PraxiaOutcome<{ ok: true }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const thread = ctx.mail.getThread({ id: threadId, cabinet_id: identity.cabinetId });
  if (!thread) return praxiaError(404, "invalid_request_error", "Conversation introuvable.");
  ctx.mail.markThreadSeen({ id: threadId, account_id: thread.account_id });
  return { ok: true, status: 200, body: { ok: true } };
}

export async function handleListContacts(
  bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MailContactsResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const byEmail = new Map<string, { name: string | null; email: string }>();
  for (const c of ctx.mail.listContacts({ cabinet_id: identity.cabinetId })) {
    byEmail.set(c.email.toLowerCase(), { name: c.name, email: c.email });
  }
  if (ctx.clients) {
    for (const cl of ctx.clients.list({ cabinet_id: identity.cabinetId })) {
      const email = (cl.contact ?? "").trim();
      if (!email.includes("@")) continue;
      const key = email.toLowerCase();
      const existing = byEmail.get(key);
      if (!existing) byEmail.set(key, { name: cl.name, email });
      else if (!existing.name && cl.name) existing.name = cl.name;
    }
  }
  const data = [...byEmail.values()]
    .sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email))
    .slice(0, 500);
  return { ok: true, status: 200, body: { data } };
}

export async function handleSearchThreads(
  query: { q?: string; account_id?: string; unread?: string; case_id?: string },
  bearer: string | null, ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<MailThreadsResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };
  if (!ctx.mail) return praxiaError(500, "api_error", "Mail store unavailable (encrypted database not mounted)");
  const mail = ctx.mail;
  const threads = mail.searchThreads({
    cabinet_id: identity.cabinetId,
    query: (query.q ?? "").slice(0, 200),
    ...(query.account_id ? { account_id: query.account_id } : {}),
    ...(query.unread === "1" ? { unreadOnly: true } : {}),
    ...(query.case_id ? { case_id: query.case_id } : {}),
  });
  const data = threads.map((t) => threadToDto(mail, t));
  sortThreadsByDateDesc(data);
  return { ok: true, status: 200, body: { data } };
}
