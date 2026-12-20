/**
 * PortalProxyLlmClient — ServerLlmClient implementation that:
 *   1. Pseudonymizes message content before sending to the portal (NEVER sends raw PII).
 *   2. POSTs to the portal endpoint (SSE streaming, OpenAI-style).
 *   3. Collects and rehydrates all SSE deltas before returning OllamaChatResponse.
 *   4. Delegates embed() to a local function — never hits the portal.
 *
 * PRIVACY INVARIANTS:
 *   - The rehydration `map` (code → original value) never leaves this process.
 *   - The license key is placed only in the Authorization header, never logged.
 *   - Raw message content is never logged.
 */
import { decide, extractHost } from "@praxia/outbound-firewall";
import { decodeJsonTexts } from "@praxia/pii-detector";

import { pseudonymizeMessages, rehydrate } from "./pseudonymizer.js";

// Inlined from @praxia/model-selector (avoids cross-rootDir import in tsconfig.electron.json).
interface OllamaMessage {
  role: "system" | "user" | "assistant";
  content: string;
  images?: readonly string[];
}

interface OllamaChatResponse {
  message: { role: "assistant"; content: string };
  done: boolean;
  total_duration?: number;
  eval_count?: number;
  prompt_eval_count?: number;
}

// Inlined from packages/server/src/api/v1/openai/handler-context.ts
// (avoids crossing rootDir boundary in tsconfig.electron.json).
interface ServerLlmClient {
  chat(input: {
    model: string;
    messages: readonly OllamaMessage[];
    workspaceSlug?: string;
  }): Promise<OllamaChatResponse>;
  embed(input: { model: string; input: string }): Promise<{ embedding: number[] }>;
  listModels(): Promise<Array<{ name: string; size?: number }>>;
}

export interface PortalProxyLlmClientOptions {
  /** Base URL of the Praxia portal (e.g. "https://portal.example.com"). */
  portalUrl: string;
  /** User's license key — sent as Bearer token. Never logged. */
  licenseKey: string;
  /** Local embedding function — called for embed(), never proxied to portal. */
  localEmbed: (input: { model: string; input: string }) => Promise<{ embedding: number[] }>;
  /** Override for testing — defaults to globalThis.fetch. */
  fetchImpl?: typeof fetch;
  /**
   * `true` : GLiNER exigé quel que soit le flag de config (app empaquetée, cf.
   * premium-gliner-policy). Absent : le pseudonymiseur lit le flag (dev).
   */
  requireGliner?: boolean | undefined;
}

// Placeholder pattern for detecting a partial/split placeholder between SSE chunks.
// Placeholders look like ⟦E<n>_<hex>⟧ where the hex salt is 8 chars.
// We buffer the tail of each chunk when it contains a partial ⟦ token.
const PARTIAL_PLACEHOLDER_RE = /⟦[^⟧]*$/;

export class PortalProxyLlmClient implements ServerLlmClient {
  private readonly portalUrl: string;
  private readonly licenseKey: string;
  private readonly localEmbed: (input: { model: string; input: string }) => Promise<{ embedding: number[] }>;
  private readonly fetchImpl: typeof fetch;
  private readonly requireGliner: boolean | undefined;

  constructor(opts: PortalProxyLlmClientOptions) {
    this.portalUrl = opts.portalUrl;
    this.licenseKey = opts.licenseKey;
    this.localEmbed = opts.localEmbed;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch;
    this.requireGliner = opts.requireGliner;
  }

  async chat(input: {
    model: string;
    messages: readonly OllamaMessage[];
    workspaceSlug?: string;
  }): Promise<OllamaChatResponse> {
    // 1. Pseudonymize: mask all messages with a SINGLE shared salt + continuous
    //    counter + shared value→code map. This eliminates cross-message code
    //    collisions (two messages can no longer produce the same ⟦E1_<salt>⟧
    //    code for different entities) and deduplicates repeated entities.
    const { masked: maskedContents, map: mergedMap } = await pseudonymizeMessages(
      input.messages.map((m) => m.content),
      this.requireGliner === undefined ? {} : { requireGliner: this.requireGliner },
    );
    const maskedMessages = input.messages.map((msg, i) => ({
      role: msg.role,
      content: maskedContents[i],
    }));

    // 2. Build the request body (masked only — no raw content, no map).
    const body = JSON.stringify({
      model: input.model,
      messages: maskedMessages,
      stream: true,
    });

    // 2b. LAST-LINE PII firewall (defense-in-depth, behind the pseudonymizer).
    //     Run the outbound-firewall PII scanner on the ALREADY-MASKED message
    //     contents just before they leave. If the GLiNER pseudonymizer missed a
    //     piece of structured PII (raw email/IBAN/SIRET/NIR/…), the regex scan
    //     catches it here and we REFUSE to egress. The scan is regex-only and
    //     synchronous (same structured-PII coverage as the pseudonymizer's regex
    //     pass) — a backstop, not a replacement for GLiNER.
    //
    //     SCOPED ON PURPOSE: we call the firewall's pure `decide()` directly on
    //     this one request. We do NOT install the global node:http(s)/fetch patch
    //     (`install()` / `attachToElectronSession()`) — that would intercept ALL
    //     network (Ollama, backend, OAuth, Stripe…) and risk breaking them. The
    //     portal host is whitelisted for this call so the ONLY blocking decision
    //     possible is `block_pii_in_body`.
    const firewallVerdict = decide(
      {
        url: `${this.portalUrl}/api/llm/chat`,
        method: "POST",
        // Valeurs DÉCODÉES des contenus JSON (sorties d'outils) : sur la forme sérialisée,
        // « \n » colle un `n` à la valeur suivante et masque téléphone, IBAN, NIR.
        body: decodeJsonTexts(maskedContents).scanText(),
        source: "premium-llm-egress",
      },
      {
        whitelist: [extractHost(this.portalUrl) ?? ""],
        scanPii: true,
      },
    );
    if (firewallVerdict.decision === "block_pii_in_body") {
      // Non-sensitive error: never include the PII values or the message content.
      throw new Error(
        "premium_llm_egress_blocked: residual PII detected in outgoing request (firewall backstop)",
      );
    }

    // 3. POST to portal (only the masked body + Authorization header).
    const response = await this.fetchImpl(`${this.portalUrl}/api/llm/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.licenseKey}`,
      },
      body,
    });

    if (!response.ok) {
      throw new Error(`Portal responded ${response.status}`);
    }

    // 4. Consume the SSE stream, accumulate deltas, rehydrate, build response.
    const assembled = await this.consumeSseStream(response, mergedMap);

    return {
      message: { role: "assistant", content: assembled },
      done: true,
    };
  }

  async embed(input: { model: string; input: string }): Promise<{ embedding: number[] }> {
    // Always local — never proxied to the portal.
    return this.localEmbed(input);
  }

  listModels(): Promise<Array<{ name: string; size?: number }>> {
    // Cloud models list is not exposed via this client.
    return Promise.resolve([]);
  }

  /**
   * Reads the SSE response body, extracts `content` deltas from
   * `data: {...}` lines (OpenAI-style), rehydrates each delta with the
   * merged placeholder map, and returns the assembled string.
   *
   * Handles placeholders split across chunk boundaries by buffering a
   * partial `⟦…` tail and prepending it to the next chunk.
   */
  private async consumeSseStream(
    response: Response,
    map: Record<string, string>,
  ): Promise<string> {
    const body = response.body;
    if (!body) return "";

    const decoder = new TextDecoder();
    const reader = body.getReader();
    let buffer = ""; // leftover text (partial line or partial placeholder)
    let assembled = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // Split on SSE line boundaries (\n\n separates events; \n separates lines within an event).
      // We process complete lines and keep any incomplete tail.
      const lines = buffer.split("\n");
      // The last element may be incomplete — keep it as the new buffer.
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (dataStr === "[DONE]") continue;

        let delta: string | undefined;
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          delta = parsed.choices?.[0]?.delta?.content;
        } catch {
          // Malformed line — skip silently (never log content).
          continue;
        }

        if (delta == null) continue;

        // Rehydrate this delta, but first handle a placeholder that may have
        // been split: append to assembled WITHOUT rehydrating yet, then check
        // for a partial tail, keep it buffered.
        assembled += delta;
      }
    }

    // Flush any remaining decoder state.
    const tail = decoder.decode(undefined, { stream: false });
    if (tail) {
      const lines = (buffer + tail).split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const dataStr = trimmed.slice(5).trim();
        if (dataStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta != null) assembled += delta;
        } catch {
          // skip
        }
      }
    }

    // Now rehydrate the fully assembled text in one shot — this handles any
    // placeholder that was split across multiple deltas.
    return rehydrate(assembled, map);
  }
}
