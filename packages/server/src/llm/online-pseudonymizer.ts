// T12 — masquage réversible de TOUT ce qui part vers le modèle en ligne (OpenRouter), sauf les noms de
// sociétés, laissés en clair (ADR-043).
//
// Enveloppe le `fetch` des deux clients en ligne (agent AI SDK, `OpenAiCompatLlmClient`) :
//   1. Requête : chaque texte de `messages` (contenu, parties texte, résultats d'outil,
//      arguments `tool_calls` (JSON décodé : valeurs et clés), raisonnement renvoyé) passe par
//      `pseudonymizeMessages` en mode STRICT, en un seul appel : un sel, une carte, des
//      jetons ⟦E<n>_<sel>⟧ stables dans toute la conversation envoyée. Puis pare-feu regex
//      sur les textes masqués (filet de sécurité).
//   2. Détecteur absent, en panne, délai dépassé (marge de premier chargement comprise),
//      fuite résiduelle ou corps illisible ⇒ `OnlinePseudonymizationError`, AUCUN appel réseau.
//   3. Réponse : JSON ou flux SSE réidentifiés côté Mac (`content`, raisonnement). Les
//      arguments d'outil ne sont réidentifiés (échappés JSON) que pour les outils LOCAUX
//      (`isLocalTool`) : un outil sortant (rechercher_web, MCP, inconnu) reçoit les jetons.
//      En flux, un jeton coupé entre deux morceaux est retenu puis rendu entier.
//   4. Champ, rôle ou type de partie inconnu (image_url, file, name, reasoning_details…)
//      ⇒ refus `unreadable_request`, jamais ignoré. Les « ⟦ ⟧ » déjà présents dans les
//      textes envoyés sont neutralisés (« ⟨ ⟩ ») : un jeton forgé ne peut pas être réidentifié.
//
// La carte jeton → valeur ne vit que le temps de l'appel, en mémoire ; jamais journalisée,
// jamais envoyée. Aucun texte n'apparaît dans les erreurs.
import type { OnlineProviderId, OnlineProviderRef } from "@praxia/model-selector";
import { decide } from "@praxia/outbound-firewall";
import {
  createDetectionCache,
  createStreamRehydrator,
  decodeJsonTexts,
  type DetectionCache,
  normalizeForPiiScan,
  PseudonymizationLeakError,
  PseudonymizationTimeoutError,
  pseudonymizeMessages,
  rehydrate,
  type StreamRehydrator,
} from "@praxia/pii-detector";
import { backendGlinerInstalled, backendGlinerStatus, type BackendGlinerStatus } from "../pii-bootstrap.js";

export type OnlinePseudonymizationReason =
  | "detector_unavailable"
  | "detector_missing"
  | "detector_downloading"
  | "residual_pii"
  | "tool_description_pii"
  | "pii_timeout"
  | "unreadable_request"
  | "host_not_allowed";

/**
 * Seuls hôtes où le modèle en ligne peut envoyer une requête, liés à leur fournisseur
 * (correspondance exacte, jamais de joker ni de sous-domaine). Hôte d'un autre fournisseur, hôte
 * inconnu, schéma autre que https, port, identifiants ou adresse non canonique ⇒ refus
 * `host_not_allowed` avant tout masquage et tout envoi. Fournisseur non vérifié : aucun hôte.
 * `eu.openrouter.ai` : point d'accès UE de la fiche OpenRouter (`euBaseUrl`). Un fournisseur ajouté sans sa
 * liste ne compile pas.
 */
export const ONLINE_LLM_HOSTS = {
  mistral: ["api.eu.mistral.ai"],
  openrouter: ["openrouter.ai", "eu.openrouter.ai"],
  scaleway: ["api.scaleway.ai"],
  ovhcloud: ["oai.endpoints.kepler.ai.cloud.ovh.net"],
  infomaniak: ["api.infomaniak.com"],
  openai: ["api.openai.com"],
} as const satisfies Record<OnlineProviderId, readonly string[]>;

/** Hôtes de CE fournisseur ; non vérifié ou inconnu (y compris `__proto__`…) : aucun. */
function hostsOf(providerId: OnlineProviderRef): readonly string[] {
  return providerId !== "unverified" && Object.hasOwn(ONLINE_LLM_HOSTS, providerId) ? ONLINE_LLM_HOSTS[providerId] : [];
}

/**
 * Hôte de `url` s'il est dans la liste de `providerId`, sinon `null`. L'URL doit déjà être canonique :
 * « https://<hôte>/… » tel quel (pas de %2e, d'antislash, de point final, de « user@ » ni de port).
 */
function allowedHost(url: string, providerId: OnlineProviderRef): string | null {
  const lower = url.toLowerCase();
  const host = hostsOf(providerId).find((h) => lower === `https://${h}` || lower.startsWith(`https://${h}/`));
  if (host === undefined) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  return parsed.protocol === "https:" && parsed.hostname === host && parsed.port === "" && parsed.username === "" && parsed.password === ""
    ? host
    : null;
}

/** Envoi refusé : la pseudonymisation n'a pas pu être garantie. Message sans aucun contenu. */
export class OnlinePseudonymizationError extends Error {
  constructor(
    readonly reason: OnlinePseudonymizationReason,
    /** Avancement du téléchargement du détecteur (raison `detector_downloading`). */
    readonly percent?: number,
    /** Outil dont la définition contient une donnée personnelle (raison `tool_description_pii`). */
    readonly tool?: string,
  ) {
    super(`Modèle en ligne : envoi refusé, données client non pseudonymisées (${reason})`);
    this.name = "OnlinePseudonymizationError";
  }
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type JsonObject = { [k: string]: Json };

interface Slot {
  text: string;
  set(masked: string): void;
}

function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const TEXT_FIELDS = ["content", "reasoning", "reasoning_content"] as const;

/** Champs admis par rôle (format OpenAI chat/completions produit par l'AI SDK). */
const MESSAGE_KEYS: Readonly<Record<string, readonly string[]>> = {
  system: ["role", "content"],
  user: ["role", "content"],
  assistant: ["role", "content", "reasoning", "reasoning_content", "tool_calls"],
  tool: ["role", "content", "tool_call_id"],
};

function unreadable(): never {
  throw new OnlinePseudonymizationError("unreadable_request");
}

function onlyKeys(o: JsonObject, allowed: readonly string[]): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) unreadable();
}

/**
 * Tous les textes d'une requête chat/completions, avec de quoi les remplacer. Tout ce qui
 * n'est pas connu (rôle, champ, type de partie, forme d'appel d'outil) fait refuser l'envoi.
 */
function collectSlots(messages: Json[]): Slot[] {
  const slots: Slot[] = [];
  for (const m of messages) {
    if (!isObject(m) || typeof m.role !== "string") unreadable();
    const allowed = MESSAGE_KEYS[m.role];
    if (!allowed) unreadable();
    onlyKeys(m, allowed);
    if (m.role === "tool" && typeof m.tool_call_id !== "string") unreadable();
    for (const field of TEXT_FIELDS) {
      const value = m[field];
      if (value === undefined || value === null) continue;
      if (typeof value === "string") slots.push({ text: value, set: (s) => (m[field] = s) });
      else if (Array.isArray(value) && field === "content") {
        for (const part of value) {
          if (!isObject(part) || part.type !== "text" || typeof part.text !== "string") unreadable();
          onlyKeys(part, ["type", "text"]);
          slots.push({ text: part.text, set: (s) => (part.text = s) });
        }
      } else unreadable();
    }
    const calls = m.tool_calls;
    if (calls === undefined || calls === null) continue;
    if (!Array.isArray(calls)) unreadable();
    for (const call of calls) {
      if (!isObject(call)) unreadable();
      onlyKeys(call, ["id", "type", "function"]);
      const fn = call.function;
      if (!isObject(fn) || typeof fn.name !== "string" || typeof fn.arguments !== "string") unreadable();
      onlyKeys(fn, ["name", "arguments"]);
      // Arguments entiers en un seul texte : `pseudonymizeMessages` décode le JSON et masque
      // valeurs ET clés d'objet (un nom en clé, réidentifié dans un tour précédent, repart).
      slots.push({ text: fn.arguments, set: (s) => (fn.arguments = s) });
    }
  }
  return slots;
}

/** « ⟦ ⟧ » d'entrée neutralisés : seuls les jetons posés par le masquage existent à l'envoi. */
function neutralize(text: string): string {
  return text.replace(/⟦/gu, "⟨").replace(/⟧/gu, "⟩");
}

function escapedMap(map: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(map).map(([c, v]) => [c, JSON.stringify(v).slice(1, -1)]));
}

/**
 * Réidentifie les chaînes d'une réponse JSON. `arguments` (JSON) : valeurs échappées, et
 * seulement sous un `function` dont le `name` est un outil local ; sinon jetons gardés.
 */
function rehydrateJson(
  v: Json,
  map: Record<string, string>,
  escaped: Record<string, string>,
  isLocalTool: (name: string) => boolean,
  localArgs = false,
): Json {
  if (typeof v === "string") return rehydrate(v, map);
  if (Array.isArray(v)) return v.map((x) => rehydrateJson(x, map, escaped, isLocalTool));
  if (!isObject(v)) return v;
  const out: JsonObject = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "arguments" && typeof x === "string") out[k] = localArgs ? rehydrate(x, escaped) : x;
    else if (k === "function" && isObject(x)) {
      out[k] = rehydrateJson(x, map, escaped, isLocalTool, typeof x.name === "string" && isLocalTool(x.name));
    } else out[k] = rehydrateJson(x, map, escaped, isLocalTool);
  }
  return out;
}

function responseHeaders(res: Response): Headers {
  const h = new Headers(res.headers);
  h.delete("content-length");
  h.delete("content-encoding");
  return h;
}

/** Réécrit un flux SSE chat/completions en réidentifiant les deltas. */
function rehydrateSse(res: Response, map: Record<string, string>, isLocalTool: (name: string) => boolean): Response {
  const body = res.body;
  if (!body) return res;
  const rehydrators = new Map<string, StreamRehydrator>();
  const get = (key: string, json: boolean): StreamRehydrator => {
    let r = rehydrators.get(key);
    if (!r) {
      r = createStreamRehydrator(map, { jsonEscape: json });
      rehydrators.set(key, r);
    }
    return r;
  };
  let meta: JsonObject = {};
  const escaped = escapedMap(map);
  /** Nom de chaque appel d'outil en cours (`<choix>:<index>`), annoncé par son premier delta. */
  const toolNames = new Map<string, string>();

  /** Vide les réidentifieurs d'un choix dans `delta` (avant finish_reason / fin de flux). */
  const flushInto = (index: number, delta: JsonObject): boolean => {
    let any = false;
    for (const [key, r] of rehydrators) {
      const [i, kind, sub] = key.split(":");
      if (Number(i) !== index) continue;
      const rest = r.flush();
      rehydrators.delete(key);
      if (!rest) continue;
      any = true;
      if (kind === "tool") {
        const calls = Array.isArray(delta.tool_calls) ? delta.tool_calls : (delta.tool_calls = []);
        let call = calls.find((c) => isObject(c) && c.index === Number(sub)) as JsonObject | undefined;
        if (!call) calls.push((call = { index: Number(sub), function: { arguments: "" } }));
        const fn = isObject(call.function) ? call.function : (call.function = {});
        fn.arguments = (typeof fn.arguments === "string" ? fn.arguments : "") + rest;
      } else if (kind) {
        const prev = delta[kind];
        delta[kind] = (typeof prev === "string" ? prev : "") + rest;
      }
    }
    return any;
  };

  const transformEvent = (j: JsonObject): void => {
    meta = { ...(j.id !== undefined ? { id: j.id } : {}), ...(j.model !== undefined ? { model: j.model } : {}), ...(j.created !== undefined ? { created: j.created } : {}) };
    if (!Array.isArray(j.choices)) return;
    for (const choice of j.choices) {
      if (!isObject(choice)) continue;
      const index = typeof choice.index === "number" ? choice.index : 0;
      const delta = isObject(choice.delta) ? choice.delta : (choice.delta = {});
      for (const field of TEXT_FIELDS) {
        const v = delta[field];
        if (typeof v === "string") delta[field] = get(`${index}:${field}`, false).push(v);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const call of delta.tool_calls) {
          if (!isObject(call) || !isObject(call.function)) continue;
          if (typeof call.index !== "number") {
            // Sans index, l'AI SDK traite chaque delta comme un NOUVEL appel complet : jamais
            // rattaché à l'appel 0 ; réidentifié en bloc s'il vise un outil local nommé ici.
            const fn = call.function;
            if (typeof fn.name === "string" && isLocalTool(fn.name) && typeof fn.arguments === "string") {
              fn.arguments = rehydrate(fn.arguments, escaped);
            }
            continue;
          }
          const sub = call.index;
          // Le nom annoncé par le PREMIER delta fait foi : un delta suivant ne peut pas le changer.
          const key = `${index}:${sub}`;
          if (typeof call.function.name === "string" && !toolNames.has(key)) toolNames.set(key, call.function.name);
          if (typeof call.function.arguments !== "string") continue;
          // Outil sortant ou inconnu : arguments laissés avec leurs jetons.
          const name = toolNames.get(key);
          if (name === undefined || !isLocalTool(name)) continue;
          call.function.arguments = get(`${index}:tool:${sub}`, true).push(call.function.arguments);
        }
      }
      if (choice.finish_reason !== null && choice.finish_reason !== undefined) flushInto(index, delta);
    }
  };

  /** Événement synthétique portant les restes non vidés (flux terminé sans finish_reason). */
  const pendingEvents = (): string => {
    const indexes = new Set([...rehydrators.keys()].map((k) => Number(k.split(":")[0])));
    let out = "";
    for (const index of indexes) {
      const delta: JsonObject = {};
      if (flushInto(index, delta)) out += `data: ${JSON.stringify({ ...meta, choices: [{ index, delta, finish_reason: null }] })}\n\n`;
    }
    return out;
  };

  const transformLine = (line: string): string => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return line;
    const data = trimmed.slice(5).trim();
    if (data === "[DONE]") return pendingEvents() + line;
    let j: Json;
    try {
      j = JSON.parse(data) as Json;
    } catch {
      // Ligne illisible : laissée avec ses jetons (une réidentification sans échappement JSON
      // pourrait casser la ligne ou injecter du contenu).
      return line;
    }
    if (!isObject(j)) return line;
    transformEvent(j);
    return `data: ${JSON.stringify(j)}`;
  };

  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  const stream = body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        let out = "";
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          out += transformLine(buffer.slice(0, nl)) + "\n";
          buffer = buffer.slice(nl + 1);
        }
        if (out) controller.enqueue(encoder.encode(out));
      },
      flush(controller) {
        buffer += decoder.decode();
        let out = buffer ? transformLine(buffer) : "";
        out += pendingEvents();
        if (out) controller.enqueue(encoder.encode(out));
      },
    }),
  );
  return new Response(stream, { status: res.status, statusText: res.statusText, headers: responseHeaders(res) });
}

async function rehydrateResponse(
  res: Response,
  map: Record<string, string>,
  isLocalTool: (name: string) => boolean,
): Promise<Response> {
  if (!res.ok || Object.keys(map).length === 0) return res;
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) return rehydrateSse(res, map, isLocalTool);
  const text = await res.text();
  let out: string;
  try {
    out = JSON.stringify(rehydrateJson(JSON.parse(text) as Json, map, escapedMap(map), isLocalTool));
  } catch {
    out = rehydrate(text, map);
  }
  return new Response(out, { status: res.status, statusText: res.statusText, headers: responseHeaders(res) });
}

function urlOf(input: string | URL | Request): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

export interface PseudonymizedFetchOptions {
  /** Outils exécutés sur ce Mac : seuls leurs arguments sont réidentifiés. Défaut : aucun. */
  isLocalTool?: (name: string) => boolean;
  /** Détections déjà faites (par texte) pour cette conversation. Défaut : cache propre à l'enveloppe. */
  cache?: DetectionCache;
  /** Le modèle GLiNER est-il installé ? (explique un refus « detector_missing »). */
  detectorInstalled?: () => boolean;
  /** État de l'approvisionnement du modèle (téléchargement en cours ou non). */
  detectorStatus?: () => BackendGlinerStatus;
  /** Plafond de durée du masquage (ms). Défaut : celui de `pseudonymizeMessages`. */
  maskingTimeoutMs?: number;
  /**
   * Appelée une fois par requête réellement envoyée, avec le nombre de valeurs distinctes remplacées
   * par un jeton (jamais les valeurs). Pas appelée si l'envoi est refusé. Sert à l'audit du tour.
   */
  onMasked?: (count: number) => void;
}

const CONVERSATION_CACHE_TTL_MS = 30 * 60_000;
const MAX_CONVERSATION_CACHES = 50;
const conversationCaches = new Map<string, { cache: DetectionCache; lastUsed: number }>();

/**
 * Cache des détections d'une conversation (fil de l'agent), en mémoire seulement :
 * oublié après 30 min d'inactivité, 50 conversations au plus. Sans identifiant : cache neuf.
 */
export function conversationDetectionCache(threadId: string | null | undefined, now: number = Date.now()): DetectionCache {
  for (const [id, entry] of conversationCaches) {
    if (now - entry.lastUsed > CONVERSATION_CACHE_TTL_MS) conversationCaches.delete(id);
  }
  if (!threadId) return createDetectionCache();
  const hit = conversationCaches.get(threadId);
  if (hit) {
    conversationCaches.delete(threadId);
    conversationCaches.set(threadId, { cache: hit.cache, lastUsed: now });
    return hit.cache;
  }
  const cache = createDetectionCache();
  conversationCaches.set(threadId, { cache, lastUsed: now });
  while (conversationCaches.size > MAX_CONVERSATION_CACHES) {
    const oldest = conversationCaches.keys().next().value;
    if (oldest === undefined) break;
    conversationCaches.delete(oldest);
  }
  return cache;
}

/**
 * `fetch` du moteur en ligne : n'envoie qu'une requête pseudonymisée (mode strict) et
 * réidentifie la réponse. À placer AVANT `withOnlineTimeout` (la détection ne consomme pas
 * le délai réseau). `providerId` vient de la fiche active, jamais de l'URL : seuls les hôtes de
 * CE fournisseur sont acceptés.
 */
export function withPseudonymizedFetch<I extends string | URL | Request>(
  providerId: OnlineProviderRef,
  inner: (input: I, init?: RequestInit) => Promise<Response>,
  options: PseudonymizedFetchOptions = {},
): (input: I, init?: RequestInit) => Promise<Response> {
  const isLocalTool = options.isLocalTool ?? (() => false);
  const cache = options.cache ?? createDetectionCache();
  const detectorInstalled = options.detectorInstalled ?? backendGlinerInstalled;
  const detectorStatus = options.detectorStatus ?? backendGlinerStatus;
  const refusal = (): OnlinePseudonymizationError => {
    if (detectorInstalled()) return new OnlinePseudonymizationError("detector_unavailable");
    const status = detectorStatus();
    return status.state === "downloading"
      ? new OnlinePseudonymizationError("detector_downloading", status.percent)
      : new OnlinePseudonymizationError("detector_missing");
  };
  return async (input, init) => {
    // Hôte vérifié en premier : hors liste fixe, rien n'est masqué ni envoyé.
    const url = urlOf(input);
    const host = allowedHost(url, providerId);
    if (host === null) throw new OnlinePseudonymizationError("host_not_allowed");
    let body: Json;
    try {
      if (typeof init?.body !== "string") throw new Error("body");
      body = JSON.parse(init.body) as Json;
      if (!isObject(body) || !Array.isArray(body.messages)) throw new Error("messages");
    } catch {
      throw new OnlinePseudonymizationError("unreadable_request");
    }
    const slots = collectSlots(body.messages);
    let masked: string[];
    let map: Record<string, string>;
    try {
      ({ masked, map } = await pseudonymizeMessages(
        slots.map((s) => neutralize(s.text)),
        {
          requireGliner: true,
          cache,
          ...(options.maskingTimeoutMs !== undefined ? { timeoutMs: options.maskingTimeoutMs } : {}),
        },
      ));
    } catch (err) {
      if (err instanceof PseudonymizationLeakError) throw new OnlinePseudonymizationError("residual_pii");
      if (err instanceof PseudonymizationTimeoutError) throw new OnlinePseudonymizationError("pii_timeout");
      // Imbrication JSON hors pile (RangeError) : la requête est illisible, le détecteur n'y est pour rien.
      if (err instanceof RangeError) throw new OnlinePseudonymizationError("unreadable_request");
      throw refusal();
    }
    slots.forEach((s, i) => s.set(masked[i] ?? ""));

    // Filet de sécurité : la regex du pare-feu scanne le corps ENTIER réellement envoyé
    // (messages masqués, mais aussi outils, descriptions, options), sur ses valeurs
    // DÉCODÉES (JSON imbriqué compris) : jamais sur la forme sérialisée, où « \n » colle un
    // `n` à la valeur suivante.
    // Feuilles décodées : valeurs ET clés d'objet, plus la version aux échappements décodés
    // des textes JSON non décodables (tronqués, trop imbriqués).
    const decodedScan = (value: unknown): string => {
      try {
        return decodeJsonTexts([JSON.stringify(value)]).scanText();
      } catch {
        throw new OnlinePseudonymizationError("unreadable_request");
      }
    };
    // Même normalisation que les messages : le texte tel quel, puis sans caractères invisibles
    // (U+200B…) et en NFKC (chiffres pleine largeur, « ［at］ »).
    const scan = (text: string): boolean =>
      [text, normalizeForPiiScan(text)].every(
        (body) =>
          decide(
            { url, method: "POST", body, source: "online-llm-egress" },
            { whitelist: [host], scanPii: true, allowLoopback: false },
          ).decision === "allow",
      );
    // Définitions d'outils (dont celles des serveurs MCP tiers) : jamais masquées, envoyées
    // à chaque tour. Une donnée personnelle dans l'une d'elles rend le mode en ligne
    // inutilisable tant que l'outil est actif : refus qui NOMME l'outil fautif.
    if (Array.isArray(body.tools)) {
      for (const t of body.tools) {
        const name = isObject(t) && isObject(t.function) && typeof t.function.name === "string" ? t.function.name : "?";
        if (!scan(decodedScan(t))) {
          throw new OnlinePseudonymizationError("tool_description_pii", undefined, name);
        }
      }
    }
    const outgoing = JSON.stringify(body);
    if (!scan(decodedScan(body))) throw new OnlinePseudonymizationError("residual_pii");

    options.onMasked?.(Object.keys(map).length);
    const res = await inner(input, { ...init, body: outgoing });
    return rehydrateResponse(res, map, isLocalTool);
  };
}
