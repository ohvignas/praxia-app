import type {
  MailProvider, RawFolder, RawThread, RawMessage, RawAttachment, OutgoingMessage, FolderRole,
} from "./provider.js";
import { sanitizeIncomingHtml } from "./sanitize.js";
import { ReauthRequiredError } from "./graph-provider.js";

export interface GmailAuthBlob { accessToken: string; refreshToken: string; expiresAt: number; }

const GMAIL = "https://gmail.googleapis.com/gmail/v1";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

export function mapGmailLabelRole(labelId: string): FolderRole {
  switch (labelId) {
    case "INBOX": return "inbox";
    case "SENT": return "sent";
    case "DRAFT": return "drafts";
    case "IMPORTANT": return "important";
    default: return "custom";
  }
}

export function decodeBase64Url(data: string): string {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

interface GmailMessagePartBody { data?: string; size?: number; attachmentId?: string }
interface GmailMessagePart {
  mimeType?: string;
  filename?: string;
  body?: GmailMessagePartBody;
  parts?: GmailMessagePart[];
  headers?: Array<{ name?: string; value?: string }>;
}

export function extractGmailBody(payload: GmailMessagePart): { html: string | null; text: string | null } {
  let html: string | null = null;
  let text: string | null = null;

  const walk = (part: GmailMessagePart): void => {
    const mime = part.mimeType?.toLowerCase() ?? "";
    const data = part.body?.data;
    if (mime === "text/html" && html === null && data) html = decodeBase64Url(data);
    else if (mime === "text/plain" && text === null && data) text = decodeBase64Url(data);
    for (const child of part.parts ?? []) walk(child);
  };

  if (payload.parts && payload.parts.length > 0) {
    for (const part of payload.parts) walk(part);
  } else if (payload.body?.data) {
    const mime = payload.mimeType?.toLowerCase() ?? "";
    const decoded = decodeBase64Url(payload.body.data);
    if (mime === "text/html") html = decoded;
    else text = decoded;
  }

  return { html: html !== null ? sanitizeIncomingHtml(html) : null, text };
}

/** Métadonnées des pièces jointes d'un payload Gmail (parties nommées avec attachmentId, récursif). */
export function extractGmailAttachments(payload: GmailMessagePart): RawAttachment[] {
  const out: RawAttachment[] = [];
  const walk = (part: GmailMessagePart): void => {
    if (part.filename && part.body?.attachmentId) {
      out.push({
        remote_id: part.body.attachmentId,
        filename: part.filename,
        mime: part.mimeType ?? "application/octet-stream",
        size: part.body.size ?? 0,
        content: null, // Gmail : contenu téléchargé à la demande via fetchAttachment
      });
    }
    for (const child of part.parts ?? []) walk(child);
  };
  walk(payload);
  return out;
}

export interface GmailProviderOpts { clientId?: string | undefined; clientSecret?: string | undefined; fetchImpl?: typeof fetch; now?: () => number; }

interface GmailLabel { id: string; name?: string; type?: string }
interface GmailMessageMeta { id: string }
interface GmailFullMessage {
  id: string;
  labelIds?: string[];
  payload?: GmailMessagePart;
}

/** Date fiable en ISO 8601 : header Date (RFC822) parsé, sinon internalDate, sinon maintenant.
 *  SQLite trie last_message_at lexicalement → l'ISO est obligatoire. */
function toIso(headerDate: string | undefined, internalDate: string | undefined): string {
  if (headerDate) {
    const t = new Date(headerDate);
    if (!Number.isNaN(t.getTime())) return t.toISOString();
  }
  if (internalDate) return new Date(Number(internalDate)).toISOString();
  return new Date().toISOString();
}

// NOTE: token refresh via `refresh_token` rafraîchit l'access token expiré (~1h) à
// chaque appel Gmail et nécessite un `client_id` Google. Le refresh token peut être
// pivoté ; le persister entre sessions (handler de sync appelant currentAuthBlob())
// est un durcissement LIVE à faire dans une tâche ultérieure.
export class GmailProvider implements MailProvider {
  private auth: GmailAuthBlob;
  private readonly opts: GmailProviderOpts;
  constructor(auth: GmailAuthBlob, opts: GmailProviderOpts = {}) {
    this.auth = auth;
    this.opts = opts;
  }
  private get fetchImpl(): typeof fetch { return this.opts.fetchImpl ?? fetch; }
  private nowMs(): number { return this.opts.now ? this.opts.now() : Date.now(); }

  async refreshAccessToken(): Promise<void> {
    if (!this.opts.clientId) throw new ReauthRequiredError("Client ID Google manquant");
    if (!this.auth.refreshToken) throw new ReauthRequiredError("Refresh token manquant");
    // client_secret : REQUIS pour un client Google « Application Web », OPTIONNEL pour
    // un client « Application de bureau » (PKCE — doc Google native-app). On ne l'envoie
    // donc que s'il est présent → le même code sert l'app desktop (client Desktop, sans
    // secret embarqué) ET le flux web backend (client Web, avec secret).
    const body = new URLSearchParams({ client_id: this.opts.clientId, grant_type: "refresh_token", refresh_token: this.auth.refreshToken });
    if (this.opts.clientSecret) body.set("client_secret", this.opts.clientSecret);
    const res = await this.fetchImpl(GOOGLE_TOKEN_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString() });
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
    const res = await this.fetchImpl(`${GMAIL}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${this.auth.accessToken}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
    if (res.status === 401) throw new ReauthRequiredError();
    if (!res.ok) throw new Error(`Gmail error ${res.status}`);
    return res;
  }

  async verify(): Promise<boolean> {
    try { const r = await this.call("/users/me/profile"); return r.ok; } catch { return false; }
  }

  async listFolders(): Promise<RawFolder[]> {
    const r = await this.call("/users/me/labels");
    const json = (await r.json()) as { labels?: GmailLabel[] };
    // TODO LIVE: unread_count par label nécessite un appel supplémentaire
    // (labels/{id}) — laissé à 0 pour rester en 1 round-trip.
    return (json.labels ?? []).map((l) => ({
      remote_id: l.id, name: l.name ?? l.id,
      role: mapGmailLabelRole(l.id), unread_count: 0,
    }));
  }

  async listThreads(args: { folderRemoteId: string; cursor: string | null }): Promise<RawThread[]> {
    const r = await this.call(`/users/me/messages?labelIds=${encodeURIComponent(args.folderRemoteId)}&maxResults=50`);
    const json = (await r.json()) as { messages?: GmailMessageMeta[] };
    // Gmail messages.list ne renvoie que des IDs. On enrichit chaque message via
    // un appel `format=metadata` (sujet/expéditeur/date/snippet) — sans le corps,
    // léger. getMessages (format=full) charge le corps à l'ouverture du thread.
    return Promise.all((json.messages ?? []).map((m) => this.threadMeta(m.id)));
  }

  private async threadMeta(id: string): Promise<RawThread> {
    const r = await this.call(
      `/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
    );
    const m = (await r.json()) as {
      id: string;
      snippet?: string;
      internalDate?: string;
      labelIds?: string[];
      payload?: { headers?: Array<{ name?: string; value?: string }> };
    };
    const headers = m.payload?.headers ?? [];
    const header = (name: string): string | undefined =>
      headers.find((h) => (h.name ?? "").toLowerCase() === name.toLowerCase())?.value;
    const date = toIso(header("Date"), m.internalDate);
    return {
      remote_id: m.id,
      subject: header("Subject") ?? "(sans objet)",
      snippet: m.snippet ?? null,
      last_message_at: date,
      unread: (m.labelIds ?? []).includes("UNREAD"),
      has_attachments: false,
    };
  }

  async getMessages(args: { threadRemoteId: string }): Promise<RawMessage[]> {
    const r = await this.call(`/users/me/messages/${args.threadRemoteId}?format=full`);
    const m = (await r.json()) as GmailFullMessage;
    const headers = m.payload?.headers ?? [];
    const header = (name: string): string | undefined =>
      headers.find((h) => (h.name ?? "").toLowerCase() === name.toLowerCase())?.value;
    const parseAddrs = (raw?: string): string[] =>
      (raw ?? "").split(",").map((a) => a.trim()).filter((a) => a.length > 0);

    const from = header("From") ?? "";
    const body = m.payload ? extractGmailBody(m.payload) : { html: null, text: null };
    const seen = !((m.labelIds ?? []).includes("UNREAD"));

    return [{
      remote_id: m.id,
      from_name: null,
      from_addr: from,
      to_addrs: parseAddrs(header("To")),
      cc_addrs: parseAddrs(header("Cc")),
      date: toIso(header("Date"), undefined),
      body_html: body.html,
      body_text: body.text,
      seen,
      attachments: m.payload ? extractGmailAttachments(m.payload) : [],
    }];
  }

  async fetchAttachment(args: { messageRemoteId: string; attachmentRemoteId: string }): Promise<Buffer> {
    const r = await this.call(`/users/me/messages/${encodeURIComponent(args.messageRemoteId)}/attachments/${encodeURIComponent(args.attachmentRemoteId)}`);
    const body = (await r.json()) as { data?: string };
    if (!body.data) throw new Error("Pièce jointe vide côté Gmail.");
    return Buffer.from(body.data, "base64url");
  }

  async send(msg: OutgoingMessage): Promise<void> {
    const lines: string[] = [];
    lines.push(`To: ${msg.to.join(", ")}`);
    if (msg.cc && msg.cc.length > 0) lines.push(`Cc: ${msg.cc.join(", ")}`);
    if (msg.bcc && msg.bcc.length > 0) lines.push(`Bcc: ${msg.bcc.join(", ")}`);
    lines.push(`Subject: ${msg.subject}`);
    lines.push(`Content-Type: ${msg.html ? "text/html" : "text/plain"}; charset=utf-8`);
    lines.push("");
    lines.push(msg.html ?? msg.text);
    const raw = Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
    await this.call("/users/me/messages/send", { method: "POST", body: JSON.stringify({ raw }) });
  }
}
