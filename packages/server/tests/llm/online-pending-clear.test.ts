// Lot (d1) — effacement de clé non confirmé (intention écrite par le principal, PRAXIA_ONLINE_PENDING_CLEAR_FILE) :
// aucun envoi en ligne vers ce fournisseur, quel que soit l'état du coffre. Fichier illisible : tout est interdit.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveChatBackend } from "../../src/llm/chat-backend.js";
import { isOnlineProviderPendingClear } from "../../src/llm/online-pending-clear.js";
import type { AiModelSettings, AiModelSettingsStoreApi } from "../../src/persistence/ai-model-settings-store.js";

const online: AiModelSettings = {
  mode: "online",
  provider: "openrouter",
  modelId: "qwen/qwen3.8-27b",
  apiKey: "sk-or-v1-FAKEFAKEFAKEFAKE0000abcd",
  consentAt: "2026-11-14T10:00:00.000Z",
  consentVersion: 2,
  acks: ["understood", "openrouter_zdr_only"],
  updatedAt: "2026-11-14T10:00:00.000Z",
};
const store: AiModelSettingsStoreApi = { get: () => online, set: () => undefined as never };

let dir = "";
let file = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "praxia-pending-srv-"));
  file = join(dir, "online-provider-pending-clear.json");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("effacement de clé non confirmé", () => {
  it("fournisseur listé : moteur local, la clé du coffre ne part pas", () => {
    writeFileSync(file, JSON.stringify({ version: 1, pendingClear: ["openrouter"] }));
    const b = resolveChatBackend({ cabinet_id: "c", env: { PRAXIA_ONLINE_PENDING_CLEAR_FILE: file }, store });
    expect(b.kind).toBe("local");
  });

  it("autre fournisseur listé, ou fichier absent : en ligne", () => {
    writeFileSync(file, JSON.stringify({ version: 1, pendingClear: ["mistral"] }));
    expect(resolveChatBackend({ cabinet_id: "c", env: { PRAXIA_ONLINE_PENDING_CLEAR_FILE: file }, store }).kind).toBe("online");
    rmSync(file);
    expect(resolveChatBackend({ cabinet_id: "c", env: { PRAXIA_ONLINE_PENDING_CLEAR_FILE: file }, store }).kind).toBe("online");
  });

  it("fichier illisible ou de forme inconnue : tous les fournisseurs interdits", () => {
    writeFileSync(file, "{pas du json");
    expect(isOnlineProviderPendingClear("openrouter", { PRAXIA_ONLINE_PENDING_CLEAR_FILE: file })).toBe(true);
    writeFileSync(file, JSON.stringify({ version: 2, pendingClear: [] }));
    expect(isOnlineProviderPendingClear("scaleway", { PRAXIA_ONLINE_PENDING_CLEAR_FILE: file })).toBe(true);
  });

  it("variable non posée : aucun blocage (dev, tests)", () => {
    expect(isOnlineProviderPendingClear("openrouter", {})).toBe(false);
  });
});
