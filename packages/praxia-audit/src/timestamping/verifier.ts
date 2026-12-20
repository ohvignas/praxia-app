// Façade de vérification — un auditeur externe peut appeler ceci pour
// confirmer qu'un proof correspond bien au head_hash audit fourni.
//
// Pour une vérification "confirmed" totale (ancrage Bitcoin réel), passer
// par le client OpenTimestamps officiel : `ots verify <file.ots>`.
import type { OtsClient, OtsVerifyResult } from "./types.js";

export async function verifyProof(
  client: OtsClient,
  hashHex: string,
  proof: Buffer,
): Promise<OtsVerifyResult> {
  return client.verify(hashHex, proof);
}
