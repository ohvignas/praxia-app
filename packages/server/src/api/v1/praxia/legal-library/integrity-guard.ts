// Garde-fou anti-altération AU RUNTIME pour les packs juridiques.
//
// Le pack installé est vérifié à l'install (signature + SHA-256), mais rien ne
// re-vérifiait au moment de SERVIR (RAG/bibliothèque). Si quelqu'un modifie un
// fichier du pack après coup (ex. injecter une fausse loi dans documents.jsonl),
// ce garde-fou le détecte avant de servir le contenu, via createPackIntegrityGate
// (signature Ed25519 + re-hash SHA-256, avec cache mtime/size pour la perf).
//
// Clé absente (dev) → garde-fou désactivé : aucune régression dev.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { createPackIntegrityGate, legalKnowledgeRoot } from "@praxia/legal-knowledge";

export interface LegalIntegrityGuard {
  /** Renvoie `null` si le pack est intègre (ou garde-fou off / pas de pack), sinon le code d'altération. */
  tamperReason(jurisdictionId: string): Promise<string | null>;
}

export function createLegalIntegrityGuard(
  signaturePublicKey: string,
  dataRoot: string,
): LegalIntegrityGuard {
  const gate = signaturePublicKey.trim().length > 0
    ? createPackIntegrityGate({ signaturePublicKey })
    : null;

  return {
    async tamperReason(jurisdictionId: string): Promise<string | null> {
      if (gate === null) return null;
      const activeDir = join(legalKnowledgeRoot(dataRoot), "active", jurisdictionId);
      // Pas de pack installé = pas d'altération (l'état "vide" est géré ailleurs).
      if (!existsSync(activeDir)) return null;
      const result = await gate.verify(activeDir);
      return result.ok ? null : (result.reason ?? "tampered");
    },
  };
}
