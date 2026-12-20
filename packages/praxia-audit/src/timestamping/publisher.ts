// Publisher horaire : lit le head_hash audit → submit OTS → save .ots → publie sur Bubble.
//
// Cron horaire géré côté Electron/main (Plan 31). Ici on expose juste `tick()`
// qui exécute une publication. DI complet (OtsClient + OtsStore + AuditChainHead +
// AuditAnchorClient) pour testabilité.
import type {
  AuditAnchorClient,
  AuditChainHead,
  OtsClient,
  OtsStore,
} from "./types.js";

export interface PublisherOptions {
  client: OtsClient;
  store: OtsStore;
  audit: AuditChainHead;
  anchor: AuditAnchorClient;
}

export type PublishResult =
  | { status: "no_entries" }
  | { status: "published"; headHash: string; entriesCount: number; storedAt: string; receiptId?: string }
  | { status: "anchor_failed"; headHash: string; entriesCount: number; storedAt: string; error: string };

export class TimestampPublisher {
  constructor(private readonly opts: PublisherOptions) {}

  /** Une tick = un publish. Idempotent côté store (au caller de dédupliquer si besoin). */
  async tick(): Promise<PublishResult> {
    const head = await this.opts.audit.getChainHead();
    if (head === null) return { status: "no_entries" };

    const proof = await this.opts.client.submit(head.headHash);
    const storedAt = await this.opts.store.save(proof);

    try {
      const res = await this.opts.anchor.publishAuditHash({
        chain_head_hash: head.headHash,
        entries_count: head.entriesCount,
        published_at: proof.submittedAt,
      });
      const out: PublishResult = {
        status: "published",
        headHash: head.headHash,
        entriesCount: head.entriesCount,
        storedAt,
      };
      if (res.ots_receipt_id !== undefined) out.receiptId = res.ots_receipt_id;
      return out;
    } catch (e) {
      // Le proof local reste valide même si l'upload Bubble échoue.
      const msg = e instanceof Error ? e.message : String(e);
      return {
        status: "anchor_failed",
        headHash: head.headHash,
        entriesCount: head.entriesCount,
        storedAt,
        error: msg,
      };
    }
  }
}
