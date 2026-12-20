/**
 * Transformation du flux de l'agent : aucun article, chiffre, taux ni arrêt n'atteint le
 * renderer sans avoir été retrouvé dans les extraits renvoyés par les outils de lecture (ou dans
 * les messages de l'avocat). Un élément non retrouvé est remplacé par CITATION_MASK DANS le flux :
 * le texte enregistré, la copie, les exports et le rechargement du fil sont donc masqués à la
 * source, et la valeur d'origine n'est écrite nulle part (ni métadonnées ni journaux).
 *
 * Un flux de texte ne peut qu'ajouter : un espace réservé déjà émis ne serait pas remplaçable. On
 * retient donc chaque partie `text-*` / `reasoning-*` EN ENTIER, sans aucun affichage progressif,
 * puis on la masque d'un bloc par `maskCitations` à son `text-end` / `reasoning-end`, avec l'index
 * des sources de ce moment (sorties d'outils arrivées entre-temps comprises). La sortie est donc
 * exactement `maskCitations(texte entier de la partie, index de fin)`, quel que soit le découpage
 * en chunks. Partie interrompue (abort, erreur, fin de flux sans fin de partie) : fermé par défaut,
 * tout ce qui suit le premier déclencheur est remplacé par un seul masque.
 */
import type { UIMessageChunk } from "ai";
import { CITATION_MASK, emptyMaskedCounts, maskCitations, type MaskedCounts, type SourceIndex, type SourceText } from "./citation-guard";
import { READ_TOOL_NAMES, WRITE_TOOL_NAMES, createCitationSources, maskDeep, maskTextArgs, toolProof, type CitationSources } from "./citation-sources";

/** Message d'erreur d'outil renvoyé au client à la place du détail technique (qui peut contenir une valeur). */
export const GENERIC_TOOL_ERROR = "L'appel d'outil a échoué.";

// Déclencheurs d'un élément citable (chiffre, nombre en lettres, article, juridiction, arrêt…).
// « un/une » ne comptent que s'ils terminent le texte (« … est un » : peut devenir « un tiers »).
const OPEN_WORDS =
  "deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|cents?|moiti[ée]|tiers|quarts?|art|articles?|cass|cour|conseil|cjue|cedh|arr[eê]ts?|pourvoi";
 
const TRIGGER_OPEN = new RegExp(
  `\\d|(?<![\\p{L}\\d])(?:${OPEN_WORDS})(?![\\p{L}])|(?<![\\p{L}\\d])(?:un|une)(?![\\p{L}])(?=\\s*$)`,
  "iu",
);
const TRIGGER_OPEN_CASE = /(?<![\p{L}\d])(?:CE|CC|CA|Soc|Civ|Crim|Com|Req|[LRD])\.?(?=[\s,]|$)/u;

function firstTrigger(s: string): number {
  const a = TRIGGER_OPEN.exec(s)?.index ?? -1;
  const b = TRIGGER_OPEN_CASE.exec(s)?.index ?? -1;
  return a === -1 ? b : b === -1 ? a : Math.min(a, b);
}

export interface CitationMaskOptions {
  /** Dernière question de l'avocat : ses propres chiffres ne sont pas des citations du modèle. */
  question: string;
  /** Textes déjà connus comme sources (historique du fil : messages de l'avocat, sorties d'outils). */
  seedSources?: readonly SourceText[];
  /** Sources partagées avec l'enveloppe des outils (alimentées avant le retour de l'outil au modèle). */
  sources?: CitationSources;
  /** Outils d'écriture : leurs sorties ne sont jamais des sources. */
  writeTools?: ReadonlySet<string>;
  /** toolCallId -> nom d'outil connu par le fil (appels approuvés : pas de `tool-input-start` dans ce flux). */
  knownTools?: ReadonlyMap<string, string>;
  /** Outils de lecture dont la sortie est une source (défaut : READ_TOOL_NAMES). */
  sourceTools?: ReadonlySet<string>;
}

type PartKind = "text" | "reasoning";
type DeltaChunk = Extract<UIMessageChunk, { type: "text-delta" }>;
/** Partie retenue : texte complet et dernières métadonnées fournisseur reçues (signature de raisonnement…). */
interface Held {
  buf: string;
  meta?: DeltaChunk["providerMetadata"];
}

export function createCitationMaskTransform(
  options: CitationMaskOptions,
): TransformStream<UIMessageChunk, UIMessageChunk> {
  const src = options.sources ?? createCitationSources(options.question, options.seedSources);
  const writeTools = options.writeTools ?? WRITE_TOOL_NAMES;
  const sourceTools = options.sourceTools ?? READ_TOOL_NAMES;
  const toolNames = new Map<string, string>();
  const pending = new Map<string, Held>();
  const inputs = new Map<string, unknown>();
  // Comptes du bandeau affiché sous la réponse : la réflexion est masquée de la même façon, mais n'y est pas comptée.
  const masked: MaskedCounts = emptyMaskedCounts();

  const idx = (): SourceIndex => src.index();
  // Après approbation, le SDK n'émet que `tool-output-available` : le nom vient alors du fil.
  // Seuls les outils de lecture connus sont des sources ; écriture, MCP, frontend ou inconnu : jamais.
  const isSource = (callId: string): boolean => {
    const name = toolNames.get(callId) ?? options.knownTools?.get(callId);
    return name !== undefined && sourceTools.has(name) && !writeTools.has(name);
  };
  const key = (kind: PartKind, id: string) => `${kind}:${id}`;

  const emit = (kind: PartKind, id: string, h: Held, controller: TransformStreamDefaultController<UIMessageChunk>, region = h.buf) => {
    const r = region ? maskCitations(region, idx()) : { text: "", masked: emptyMaskedCounts() };
    if (kind === "text") {
      masked.article += r.masked.article;
      masked.chiffre += r.masked.chiffre;
      masked.jurisprudence += r.masked.jurisprudence;
    }
    // Les métadonnées fournisseur (signature d'un raisonnement) sont portées par le seul delta émis.
    if (r.text || h.meta !== undefined) {
      controller.enqueue({ type: `${kind}-delta`, id, delta: r.text, ...(h.meta !== undefined ? { providerMetadata: h.meta } : {}) });
    }
  };

  /**
   * Partie interrompue (abort, erreur, fin de flux sans fin de partie) : le fragment peut être
   * un élément incomplet (« vingt- », « L. 12 »). À partir du premier déclencheur, tout est remplacé
   * par le masque ; jamais de fragment non tranché en clair.
   */
  const flushAll = (controller: TransformStreamDefaultController<UIMessageChunk>) => {
    for (const [k, h] of pending) {
      const sep = k.indexOf(":");
      const kind = k.slice(0, sep) as PartKind;
      const id = k.slice(sep + 1);
      const open = firstTrigger(h.buf);
      if (open === -1) {
        emit(kind, id, h, controller);
        continue;
      }
      emit(kind, id, h, controller, h.buf.slice(0, open));
      if (kind === "text") masked.chiffre += 1;
      controller.enqueue({ type: `${kind}-delta`, id, delta: CITATION_MASK });
    }
    pending.clear();
  };

  return new TransformStream<UIMessageChunk, UIMessageChunk>({
    transform(chunk, controller) {
      switch (chunk.type) {
        case "tool-input-start":
          toolNames.set(chunk.toolCallId, chunk.toolName);
          break;
        case "tool-input-delta":
          // Arguments en cours de frappe : jamais relayés bruts (ils peuvent contenir du texte non vérifié).
          return;
        case "tool-input-available":
          toolNames.set(chunk.toolCallId, chunk.toolName);
          inputs.set(chunk.toolCallId, chunk.input);
          controller.enqueue({ ...chunk, input: maskTextArgs(chunk.input, idx()) });
          return;
        case "tool-input-error":
          // Jamais l'entrée ni le texte d'erreur bruts (ils contiennent souvent la valeur) : message générique.
          controller.enqueue({ ...chunk, input: {}, errorText: GENERIC_TOOL_ERROR });
          return;
        case "tool-output-error":
          controller.enqueue({ ...chunk, errorText: GENERIC_TOOL_ERROR });
          return;
        case "tool-output-available":
          if (!isSource(chunk.toolCallId)) {
            // Aperçu rédigé par le modèle, outil MCP/frontend ou appel inconnu : jamais une source, masqué avant le client.
            controller.enqueue({ ...chunk, output: maskDeep(chunk.output, idx()) });
            return;
          }
          // Sans l'entrée de l'appel, la recopie ne peut pas être retirée : pas ajoutée (`guardTools` l'a déjà fait).
          if (inputs.has(chunk.toolCallId)) {
            src.addProof(toolProof(chunk.output, inputs.get(chunk.toolCallId), toolNames.get(chunk.toolCallId)));
          }
          break;
        case "text-start":
        case "reasoning-start": {
          // Un début répété sur une partie ouverte ne vide jamais le texte déjà retenu.
          const k = key(chunk.type === "text-start" ? "text" : "reasoning", chunk.id);
          if (!pending.has(k)) pending.set(k, { buf: "" });
          break;
        }
        case "text-delta":
        case "reasoning-delta": {
          const kind: PartKind = chunk.type === "text-delta" ? "text" : "reasoning";
          const k = key(kind, chunk.id);
          const h = pending.get(k) ?? { buf: "" };
          h.buf += chunk.delta;
          if (chunk.providerMetadata !== undefined) h.meta = chunk.providerMetadata;
          pending.set(k, h);
          return; // retenu jusqu'à la fin de la partie
        }
        case "text-end":
        case "reasoning-end": {
          const kind: PartKind = chunk.type === "text-end" ? "text" : "reasoning";
          const k = key(kind, chunk.id);
          const h = pending.get(k);
          pending.delete(k);
          if (h) emit(kind, chunk.id, h, controller);
          break;
        }
        case "finish":
        case "abort":
        case "error":
          flushAll(controller);
          if (chunk.type === "finish" && masked.article + masked.chiffre + masked.jurisprudence > 0) {
            // Comptes seulement : jamais la valeur masquée.
            controller.enqueue({
              type: "message-metadata",
              messageMetadata: { custom: { citationCheck: { masked: { ...masked } } } },
            });
          }
          break;
        default:
          break;
      }
      controller.enqueue(chunk);
    },
    flush(controller) {
      flushAll(controller);
    },
  });
}
