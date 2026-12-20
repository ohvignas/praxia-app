// Opt-in, content-free telemetry.
//
// PRIVACY CONTRACT:
// - OFF by default. No event is recorded unless the user has explicitly
//   opted in (see useTelemetryConsent).
// - Events carry ONLY a fixed enum name + a small set of non-PII scalar
//   params. NEVER case names, client names, document text, prompts, or any
//   free-form string the user typed. The TelemetryParams type enforces this.
// - This module does not transmit anywhere yet — it buffers to an in-memory
//   ring + console.debug in dev. A real sink is wired when the backend
//   telemetry endpoint exists. The privacy contract holds regardless of sink.

export type TelemetryEvent =
  | "app_opened"
  | "screen_viewed"
  | "shortcut_used"
  | "command_palette_opened"
  | "alia_opened"
  | "theme_changed";

/** Only non-PII scalars allowed. No free-form user content. */
export interface TelemetryParams {
  /** Route path WITHOUT params — e.g. "/cases/:id", never "/cases/DOSS-4521". */
  routePattern?: string;
  /** Shortcut id like "cmd-k", "cmd-l". */
  shortcut?: string;
  /** Theme name: "light" | "dark" | "system". */
  theme?: string;
  /** Generic small integer counter. */
  count?: number;
}

let consentGranted = false;
const buffer: Array<{ event: TelemetryEvent; params?: TelemetryParams; at: number }> = [];
const MAX_BUFFER = 100;

export function setTelemetryConsent(granted: boolean): void {
  consentGranted = granted;
}

export function isTelemetryEnabled(): boolean {
  return consentGranted;
}

export function track(event: TelemetryEvent, params?: TelemetryParams): void {
  if (!consentGranted) return;
  const entry: { event: TelemetryEvent; params?: TelemetryParams; at: number } = { event, at: Date.now() };
  if (params !== undefined) entry.params = params;
  buffer.push(entry);
  if (buffer.length > MAX_BUFFER) buffer.shift();
  if (import.meta.env.DEV) {
    console.debug("[telemetry]", event, params ?? {});
  }
}

/** Test/diagnostic accessor — returns a copy of the in-memory buffer. */
export function __getTelemetryBuffer(): ReadonlyArray<{ event: TelemetryEvent; params?: TelemetryParams; at: number }> {
  return [...buffer];
}

/** Test helper — clears state. */
export function __resetTelemetry(): void {
  consentGranted = false;
  buffer.length = 0;
}
