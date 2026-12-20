import type { MailProvider } from "./provider.js";
import { ImapProvider, type ImapConfig } from "./imap-provider.js";
import { GraphProvider, type GraphAuthBlob } from "./graph-provider.js";
import { GmailProvider, type GmailAuthBlob } from "./gmail-provider.js";
import type { MailProviderKind } from "../persistence/mail-store.js";

export function makeProvider(kind: MailProviderKind, authBlob: string): MailProvider {
  if (kind === "imap") {
    const cfg = JSON.parse(authBlob) as ImapConfig;
    return new ImapProvider(cfg);
  }
  if (kind === "microsoft") {
    const blob = JSON.parse(authBlob) as GraphAuthBlob;
    return new GraphProvider(blob, { clientId: process.env.PRAXIA_MS_CLIENT_ID });
  }
  if (kind === "gmail") {
    const blob = JSON.parse(authBlob) as GmailAuthBlob;
    return new GmailProvider(blob, { clientId: process.env.PRAXIA_GOOGLE_CLIENT_ID, clientSecret: process.env.PRAXIA_GOOGLE_CLIENT_SECRET });
  }
  throw new Error(`Provider '${String(kind)}' inconnu`);
}
