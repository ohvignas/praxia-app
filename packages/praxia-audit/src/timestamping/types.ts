// Types publics du sous-module timestamping (§14.7).
//
// Un OtsProof est un fichier .ots (binaire) émis par les calendars
// OpenTimestamps qui prouvera, une fois "upgraded" via Bitcoin, qu'un hash
// existait à un moment donné — sans dépendre de Praxia ou Bubble.

export interface OtsProof {
  /** Hash SHA-256 du document timestampé (hex, 64 chars). */
  hashHex: string;
  /** Fichier .ots binaire retourné par les calendars. */
  proof: Buffer;
  /** Calendars utilisés (URLs). */
  calendars: string[];
  /** Date de soumission ISO. */
  submittedAt: string;
}

/** Statut de vérification d'un OtsProof. */
export type OtsVerifyStatus =
  /** Proof pending (calendar a accepté, pas encore ancré dans Bitcoin) */
  | "pending"
  /** Proof ancré + vérifié vs un block Bitcoin réel */
  | "confirmed"
  /** Proof corrompu ou hash mismatch */
  | "invalid";

export interface OtsVerifyResult {
  status: OtsVerifyStatus;
  /** Si confirmed : timestamp du block Bitcoin (unix s). */
  blockTimeUnix?: number;
  /** Si invalid : raison. */
  reason?: string;
}

/** Client OpenTimestamps (soumission + vérification). */
export interface OtsClient {
  /** Soumet un hash aux calendars et retourne un proof initial pending. */
  submit(hashHex: string): Promise<OtsProof>;
  /** Vérifie un proof vs le hash d'origine. */
  verify(hashHex: string, proof: Buffer): Promise<OtsVerifyResult>;
}

/** Stockage des fichiers .ots sur disque (DI pour test). */
export interface OtsStore {
  /** Persiste un proof, retourne le chemin/identifiant utilisé. */
  save(proof: OtsProof): Promise<string>;
  /** Liste les proofs stockés (ordre chronologique). */
  list(): Promise<OtsProof[]>;
}

/** Sous-ensemble du BubbleClient nécessaire au publisher. */
export interface AuditAnchorClient {
  publishAuditHash(input: {
    chain_head_hash: string;
    entries_count: number;
    published_at: string;
  }): Promise<{ ots_receipt_id?: string }>;
}

/** Sous-ensemble du AuditLogger nécessaire au publisher. */
export interface AuditChainHead {
  getChainHead(): Promise<{ headHash: string; entriesCount: number } | null>;
}
