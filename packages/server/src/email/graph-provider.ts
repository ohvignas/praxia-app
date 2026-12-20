import type {
  MailProvider, RawFolder, RawThread, RawMessage, RawAttachment, OutgoingMessage, FolderRole,
} from "./provider.js";
import { sanitizeIncomingHtml } from "./sanitize.js";

export interface GraphAuthBlob { accessToken: string; refreshToken: string; expiresAt: number; }

// Lever pour signaler au handler de sync de passer le compte en needs_reauth.
export class ReauthRequiredError extends Error {
  constructor(message = "Microsoft re-authentication required") {
    super(message);
    this.name = "ReauthRequiredError";
  }
}

const GRAPH = "https://graph.microsoft.com/v1.0";
const MS_TOKEN_ENDPOINT = "https://login.microsoftonline.com/common/oauth2/v2.0/token";

export function mapGraphFolderRole(wellKnownName?: string, displayName?: string): FolderRole {
  switch ((wellKnownName ?? "").toLowerCase()) {
    case "inbox": return "inbox";
    case "sentitems": return "sent";
    case "drafts": return "drafts";
    case "archive": return "archive";
  }
  // Comptes Microsoft personnels (MSA) : Graph ne renvoie souvent PAS `wellKnownName`.
  // Sans ce repli, l'inbox n'est jamais identifiée → la synchro ne récupère aucun
  // message (le moteur ne synchronise que le dossier de rôle "inbox").
  switch ((displayName ?? "").trim().toLowerCase()) {
    case "inbox": return "inbox";
    case "sent items": return "sent";
    case "drafts": return "drafts";
    case "archive": return "archive";
    default: return "custom";
  }
}

interface GraphRecipient { emailAddress?: { name?: string; address?: string } }
interface GraphMessage {
  id: string; subject?: string; bodyPreview?: string; receivedDateTime?: string;
  isRead?: boolean; hasAttachments?: boolean;
  from?: GraphRecipient; toRecipients?: GraphRecipient[]; ccRecipients?: GraphRecipient[];
  body?: { contentType?: string; content?: string };
}

export interface GraphProviderOpts { clientId?: string | undefined; fetchImpl?: typeof fetch; now?: () => number; }

// NOTE: token refresh via `refresh_token` (ci-dessous) rafraîchit l'access token
// expiré (~1h) à chaque appel Graph et nécessite `PRAXIA_MS_CLIENT_ID`. Le refresh
// token peut être pivoté par Microsoft ; le persister entre sessions (handler de
// sync appelant un futur store.updateAccountAuthBlob avec `currentAuthBlob()`) est
// un durcissement LIVE à faire dans une tâche ultérieure.
export class GraphProvider implements MailProvider {
  private auth: GraphAuthBlob;
  private readonly opts: GraphProviderOpts;
  constructor(auth: GraphAuthBlob, opts: GraphProviderOpts = {}) {
    this.auth = auth;
    this.opts = opts;
  }
  private get fetchImpl(): typeof fetch { return this.opts.fetchImpl ?? fetch; }
  private nowMs(): number { return this.opts.now ? this.opts.now() : Date.now(); }

  async refreshAccessToken(): Promise<void> {
    if (!this.opts.clientId) throw new ReauthRequiredError("Client ID Microsoft manquant");
    if (!this.auth.refreshToken) throw new ReauthRequiredError("Refresh token manquant");
    const body = new URLSearchParams({ client_id: this.opts.clientId, grant_type: "refresh_token", refresh_token: this.auth.refreshToken, scope: "Mail.Read Mail.ReadWrite Mail.Send offline_access User.Read" });
    const res = await this.fetchImpl(MS_TOKEN_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString() });
    if (!res.ok) throw new ReauthRequiredError(`Échec du refresh (${res.status})`);
    const json = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number };
    this.auth = { accessToken: json.access_token, refreshToken: json.refresh_token ?? this.auth.refreshToken, expiresAt: this.nowMs() + json.expires_in * 1000 };
  }

  private async ensureFreshToken(): Promise<void> {
    // marge 60s avant expiration
    if (this.auth.expiresAt - this.nowMs() < 60_000) await this.refreshAccessToken();
  }

  /** Tokens courants (potentiellement rafraîchis) — pour persistance par l'appelant. */
  currentAuthBlob(): string { return JSON.stringify(this.auth); }

  private async call(path: string, init?: RequestInit): Promise<Response> {
    await this.ensureFreshToken();
    const res = await this.fetchImpl(`${GRAPH}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${this.auth.accessToken}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
    if (res.status === 401) throw new ReauthRequiredError();
    if (!res.ok) throw new Error(`Graph error ${res.status}`);
    return res;
  }

  async verify(): Promise<boolean> {
    try { const r = await this.call("/me"); return r.ok; } catch { return false; }
  }

  async listFolders(): Promise<RawFolder[]> {
    const r = await this.call("/me/mailFolders?$top=50");
    const json = (await r.json()) as { value: Array<{ id: string; displayName?: string; wellKnownName?: string; unreadItemCount?: number }> };
    return json.value.map((f) => ({
      remote_id: f.id, name: f.displayName ?? f.id,
      role: mapGraphFolderRole(f.wellKnownName, f.displayName), unread_count: f.unreadItemCount ?? 0,
    }));
  }

  async listThreads(args: { folderRemoteId: string; cursor: string | null }): Promise<RawThread[]> {
    const r = await this.call(`/me/mailFolders/${args.folderRemoteId}/messages?$top=50&$select=id,subject,bodyPreview,receivedDateTime,isRead,hasAttachments`);
    const json = (await r.json()) as { value: GraphMessage[] };
    return json.value.map((m) => ({
      remote_id: m.id, subject: m.subject ?? "(sans objet)", snippet: m.bodyPreview ?? null,
      last_message_at: m.receivedDateTime ?? new Date().toISOString(),
      unread: !(m.isRead ?? false), has_attachments: m.hasAttachments ?? false,
    }));
  }

  async getMessages(args: { threadRemoteId: string }): Promise<RawMessage[]> {
    const r = await this.call(`/me/messages/${encodeURIComponent(args.threadRemoteId)}?$select=id,from,toRecipients,ccRecipients,receivedDateTime,body,isRead,hasAttachments`);
    const m = (await r.json()) as GraphMessage;
    const isHtml = m.body?.contentType?.toLowerCase() === "html";
    const addrs = (list?: GraphRecipient[]): string[] => (list ?? []).map((x) => x.emailAddress?.address).filter((a): a is string => !!a);
    // Échec de la liste des PJ ≠ échec du message : on livre le message, les PJ reviendront à la prochaine sync.
    let attachments: RawAttachment[] = [];
    if (m.hasAttachments) {
      try {
        attachments = await this.listAttachments(m.id);
      } catch {
        attachments = [];
      }
    }
    return [{
      remote_id: m.id,
      from_name: m.from?.emailAddress?.name ?? null,
      from_addr: m.from?.emailAddress?.address ?? "",
      to_addrs: addrs(m.toRecipients), cc_addrs: addrs(m.ccRecipients),
      date: m.receivedDateTime ?? new Date().toISOString(),
      body_html: isHtml && m.body?.content ? sanitizeIncomingHtml(m.body.content) : null,
      body_text: !isHtml ? (m.body?.content ?? null) : null,
      seen: m.isRead ?? false,
      attachments,
    }];
  }

  /** Métadonnées des PJ d'un message — contenu téléchargé à la demande via fetchAttachment. */
  private async listAttachments(messageRemoteId: string): Promise<RawAttachment[]> {
    const r = await this.call(`/me/messages/${encodeURIComponent(messageRemoteId)}/attachments?$select=id,name,contentType,size`);
    const json = (await r.json()) as { value?: Array<{ id: string; name?: string; contentType?: string; size?: number }> };
    return (json.value ?? []).map((a) => ({
      remote_id: a.id,
      filename: a.name ?? "piece-jointe",
      mime: a.contentType ?? "application/octet-stream",
      size: a.size ?? 0,
      content: null,
    }));
  }

  async fetchAttachment(args: { messageRemoteId: string; attachmentRemoteId: string }): Promise<Buffer> {
    const r = await this.call(`/me/messages/${encodeURIComponent(args.messageRemoteId)}/attachments/${encodeURIComponent(args.attachmentRemoteId)}`);
    const json = (await r.json()) as { contentBytes?: string };
    if (!json.contentBytes) throw new Error("Pièce jointe sans contenu côté Microsoft.");
    return Buffer.from(json.contentBytes, "base64");
  }

  async send(msg: OutgoingMessage): Promise<void> {
    await this.call("/me/sendMail", {
      method: "POST",
      body: JSON.stringify({
        message: {
          subject: msg.subject,
          body: { contentType: msg.html ? "html" : "text", content: msg.html ?? msg.text },
          toRecipients: msg.to.map((a) => ({ emailAddress: { address: a } })),
          ccRecipients: (msg.cc ?? []).map((a) => ({ emailAddress: { address: a } })),
          bccRecipients: (msg.bcc ?? []).map((a) => ({ emailAddress: { address: a } })),
        },
        saveToSentItems: true,
      }),
    });
  }
}
