/**
 * gliner-bootstrap — enregistre le détecteur GLiNER (NER) utilisé par
 * `pseudonymizer.ts` pour masquer les noms de personnes avant un envoi
 * vers le LLM cloud premium.
 *
 * COÛT DE DÉMARRAGE : NUL.
 *   - `setGlinerDetector(...)` ne fait qu'enregistrer une instance.
 *   - `GlinerDetectorImpl` a un constructeur trivial (aucune I/O) : le modèle
 *     ONNX fp32 (~1,16 Go, dossier LOCAL, jamais téléchargé par le paquet) n'est
 *     vérifié (taille + SHA-256 contre GLINER_MANIFEST) et chargé qu'au PREMIER
 *     `detect()`, puis gardé résident. `@huggingface/transformers` (tokenizer)
 *     et `onnxruntime-node` ne sont importés qu'à ce premier appel.
 *   - On peut donc appeler ceci hors du chemin critique du splash sans ralentir
 *     l'ouverture de la fenêtre (« window-first »).
 *
 * MODE PAR DÉFAUT = STRICT : GLiNER absent, en échec, en timeout ou
 * incohérent ⇒ `GlinerUnavailableError`, l'envoi est REFUSÉ.
 * MODE NON STRICT (`PRAXIA_PREMIUM_REQUIRE_GLINER=0`, fail-open) : si le
 * chargement du modèle échoue, `detect()` garde la regex et `pseudonymize()` a
 * son propre repli regex : l'envoi cloud n'est pas bloqué, mais un nom propre
 * nu peut partir en clair.
 * (Le dossier du modèle n'est pas encore passé ici : défaut
 * `~/.praxia/models/gliner_multi_pii-v1` — reste F0.)
 */
import { GlinerDetectorImpl, setGlinerDetector } from "@praxia/pii-detector";

let registered = false;

/**
 * Enregistre une fois le détecteur GLiNER à chargement paresseux.
 * Idempotent : un 2e appel est un no-op.
 */
export function registerGlinerDetector(): void {
  if (registered) return;
  registered = true;
  // Constructeur léger : pas de téléchargement ici. Le modèle se charge au
  // premier detect() (déclenché uniquement par un chat cloud premium consenti).
  setGlinerDetector(new GlinerDetectorImpl());
}
