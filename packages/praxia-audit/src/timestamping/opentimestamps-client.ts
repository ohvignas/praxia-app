// Client OpenTimestamps minimal — interface + implémentation HTTP simple.
//
// Le protocole OTS canonique (RFC-like, voir https://opentimestamps.org/) :
//   POST /digest body=hash(32o)  → application/octet-stream timestamp partiel
//
// Cette impl envoie en parallèle aux calendars publics et concatène les
// timestamps reçus dans une enveloppe simple. La vérification complète
// (upgrade vers Bitcoin, parsing du fichier .ots officiel) reste hors scope
// V1 — on enregistre les bytes bruts qu'un auditeur externe peut valider
// avec le client OpenTimestamps officiel (`ots verify`).
import type { OtsClient, OtsProof, OtsVerifyResult } from "./types.js";

export const DEFAULT_CALENDARS = [
  "https://a.pool.opentimestamps.org",
  "https://b.pool.opentimestamps.org",
  "https://alice.btc.calendar.opentimestamps.org",
];

export interface HttpOtsClientOptions {
  calendars?: string[];
  fetchImpl?: typeof globalThis.fetch;
  timeoutMs?: number;
}

export class HttpOtsClient implements OtsClient {
  private readonly calendars: string[];
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly timeoutMs: number;

  constructor(options: HttpOtsClientOptions = {}) {
    this.calendars = options.calendars ?? DEFAULT_CALENDARS;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  async submit(hashHex: string): Promise<OtsProof> {
    if (!/^[a-f0-9]{64}$/.test(hashHex)) {
      throw new Error(`[ots] invalid hashHex: must be 64 hex chars (sha256)`);
    }
    const body = Buffer.from(hashHex, "hex");

    const results = await Promise.allSettled(
      this.calendars.map((cal) => this.submitToCalendar(cal, body)),
    );
    const proofs: Buffer[] = [];
    const usedCalendars: string[] = [];
    for (let i = 0; i < results.length; i++) {
      const r = results[i]!;
      if (r.status === "fulfilled") {
        proofs.push(r.value);

        usedCalendars.push(this.calendars[i]!);
      }
    }
    if (proofs.length === 0) {
      throw new Error("[ots] all calendars failed");
    }
    return {
      hashHex,
      proof: this.envelope(hashHex, usedCalendars, proofs),
      calendars: usedCalendars,
      submittedAt: new Date().toISOString(),
    };
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- parseEnvelope is sync; signature matches OtsClient
  async verify(hashHex: string, proof: Buffer): Promise<OtsVerifyResult> {
    try {
      const env = this.parseEnvelope(proof);
      if (env.hashHex !== hashHex) {
        return { status: "invalid", reason: "hash mismatch" };
      }
      if (env.calendarProofs.length === 0) {
        return { status: "invalid", reason: "empty proof" };
      }
      // V1 : on certifie "pending" tant que l'upgrade Bitcoin n'est pas fait.
      // Un auditeur peut passer le proof à `ots verify` pour confirmation.
      return { status: "pending" };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return { status: "invalid", reason: msg };
    }
  }

  private async submitToCalendar(calendar: string, body: Buffer): Promise<Buffer> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(`${calendar}/digest`, {
        method: "POST",
        body,
        headers: { "Content-Type": "application/octet-stream" },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`${calendar} → HTTP ${res.status}`);
      const ab = await res.arrayBuffer();
      return Buffer.from(ab);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Enveloppe simple custom (pas le format `.ots` officiel) :
   *   magic(4) || hash(32) || nCal(u8) || repeat[calLen(u16BE) || calBytes || proofLen(u32BE) || proofBytes]
   */
  private envelope(hashHex: string, calendars: string[], proofs: Buffer[]): Buffer {
    const chunks: Buffer[] = [Buffer.from("PRXO", "utf-8"), Buffer.from(hashHex, "hex")];
    chunks.push(Buffer.from([calendars.length]));
    for (let i = 0; i < calendars.length; i++) {
      const cal = Buffer.from(calendars[i]!, "utf-8");
      const calLen = Buffer.alloc(2);
      calLen.writeUInt16BE(cal.length);

      const proof = proofs[i]!;
      const proofLen = Buffer.alloc(4);
      proofLen.writeUInt32BE(proof.length);
      chunks.push(calLen, cal, proofLen, proof);
    }
    return Buffer.concat(chunks);
  }

  private parseEnvelope(buf: Buffer): { hashHex: string; calendarProofs: Buffer[] } {
    if (buf.length < 4 + 32 + 1) throw new Error("envelope too short");
    if (buf.subarray(0, 4).toString("utf-8") !== "PRXO") throw new Error("bad magic");
    const hashHex = buf.subarray(4, 36).toString("hex");
    const nCal = buf.readUInt8(36);
    let off = 37;
    const calendarProofs: Buffer[] = [];
    for (let i = 0; i < nCal; i++) {
      const calLen = buf.readUInt16BE(off);
      off += 2 + calLen;
      const proofLen = buf.readUInt32BE(off);
      off += 4;
      calendarProofs.push(buf.subarray(off, off + proofLen));
      off += proofLen;
    }
    return { hashHex, calendarProofs };
  }
}

/** Client de test qui retourne des proofs déterministes sans I/O. */
export class InMemoryOtsClient implements OtsClient {
  private readonly proofs = new Map<string, OtsProof>();

  // eslint-disable-next-line @typescript-eslint/require-await -- pure stub for tests
  async submit(hashHex: string): Promise<OtsProof> {
    if (!/^[a-f0-9]{64}$/.test(hashHex)) throw new Error("[ots] invalid hashHex");
    const proof: OtsProof = {
      hashHex,
      proof: Buffer.concat([Buffer.from("MOCK", "utf-8"), Buffer.from(hashHex, "hex")]),
      calendars: ["mock://test"],
      submittedAt: new Date().toISOString(),
    };
    this.proofs.set(hashHex, proof);
    return proof;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- pure stub for tests
  async verify(hashHex: string, proof: Buffer): Promise<OtsVerifyResult> {
    if (proof.subarray(0, 4).toString("utf-8") !== "MOCK") {
      return { status: "invalid", reason: "not a mock proof" };
    }
    if (proof.subarray(4, 36).toString("hex") !== hashHex) {
      return { status: "invalid", reason: "hash mismatch" };
    }
    return { status: "confirmed", blockTimeUnix: 1_716_120_000 };
  }
}
