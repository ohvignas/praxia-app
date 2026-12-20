import type { MailAttachmentDto } from "@/lib/api/mail";
import { liensInertes, neutraliserLiensHtml } from "@/lib/liens-inertes";

/** Styles injectés pour que les emails HTML (souvent en tableaux) restent lisibles. */
export const EMAIL_BODY_CSS = `
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 16px;
    font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    color: #18181b;
    word-wrap: break-word;
    overflow-wrap: anywhere;
    background: #fff;
  }
  img { max-width: 100% !important; height: auto !important; }
  table { max-width: 100% !important; border-collapse: collapse; }
  td, th { word-break: break-word; }
  pre { white-space: pre-wrap; font-family: inherit; }
  a { color: #2563eb; text-decoration: underline; }
  blockquote { margin: 0.5em 0; padding-left: 12px; border-left: 3px solid #e4e4e7; }
`;

export function normalizeContentId(cid: string): string {
  return cid.replace(/^<|>$/g, "").trim().toLowerCase();
}

/** Extrait le fragment utile quand l'email est un document HTML complet. */
export function extractEmailBodyHtml(html: string): string {
  const trimmed = html.trim();
  if (!trimmed) return "";
  const bodyMatch = trimmed.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch?.[1]) return bodyMatch[1].trim();
  return trimmed
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<\/?html[^>]*>/gi, "")
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .trim();
}

/** Restaure les src distantes neutralisées par le sanitizer serveur. */
export function restoreRemoteImages(html: string): string {
  return html.replace(
    /data-blocked-src="([^"]*)"/g,
    (_m, enc: string) => `src="${decodeURIComponent(enc).replace(/"/g, "%22")}"`,
  );
}

export function buildEmailSrcdoc(html: string, demandeImages: boolean): string {
  // Banc procès : aucune image distante, même sur demande (ni pixel de suivi, ni requête hors de Praxia).
  const allowImages = demandeImages && !liensInertes();
  const csp = allowImages
    ? "default-src 'none'; img-src data: blob: https: http:; style-src 'unsafe-inline' https: http:; style-src-elem 'unsafe-inline' https: http:; font-src data: https: http:; connect-src 'none'"
    : "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; style-src-elem 'unsafe-inline'; font-src data:; connect-src 'none'";
  const fragment = extractEmailBodyHtml(html);
  const complet = allowImages ? restoreRemoteImages(fragment) : fragment;
  // Banc procès : liens du courriel en texte (adresse affichée), sans cible.
  const inertes = liensInertes();
  const body = inertes ? neutraliserLiensHtml(complet) : complet;
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    `<style>${EMAIL_BODY_CSS}</style>` +
    (inertes ? "</head><body>" : '<base target="_blank"></head><body>') +
    body +
    "</body></html>"
  );
}

export function hasRemoteVisuals(html: string): boolean {
  return /data-blocked-src/i.test(html) || /url\(\s*["']?https?:\/\//i.test(html);
}

export interface ResolvedInlineHtml {
  html: string;
  revoke: () => void;
}

/** Remplace uniquement les cid: mappés (content_id) — pas de fetch spéculatif. */
export async function resolveInlineCidImages(
  html: string,
  attachments: readonly MailAttachmentDto[],
  fetchBlob: (att: MailAttachmentDto) => Promise<Blob>,
): Promise<ResolvedInlineHtml> {
  const blobUrls: string[] = [];
  const revoke = (): void => {
    for (const u of blobUrls) URL.revokeObjectURL(u);
  };

  let body = restoreRemoteImages(html);
  const byCid = new Map<string, MailAttachmentDto>();
  for (const att of attachments) {
    if (att.content_id) byCid.set(normalizeContentId(att.content_id), att);
  }

  const cidRefs = [...body.matchAll(/\bcid:([^"'\s>]+)/gi)].map((m) => m[1]!);
  for (const rawCid of cidRefs) {
    const att = byCid.get(normalizeContentId(rawCid));
    if (!att || !att.mime.startsWith("image/")) continue;
    try {
      const blob = await fetchBlob(att);
      const url = URL.createObjectURL(blob);
      blobUrls.push(url);
      body = body.replace(new RegExp(`cid:${escapeRegExp(rawCid)}`, "gi"), url);
    } catch {
      /* PJ inline indisponible */
    }
  }

  return { html: body, revoke };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
