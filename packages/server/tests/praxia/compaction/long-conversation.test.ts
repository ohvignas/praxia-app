// Conversation plus longue que la fenêtre : résumée par morceaux, avec le VRAI masquage (GLiNER simulé, données fictives).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { countGlinerWindows, createDetectionCache, setGlinerDetector, type PiiEntity } from "@praxia/pii-detector";
import { SCHEMA_SQL } from "../../../src/persistence/schema.js";
import { OpenAiCompatLlmClient } from "../../../src/llm/openai-compat-llm-client.js";
import { withPseudonymizedFetch } from "../../../src/llm/online-pseudonymizer.js";
import { OPENROUTER_BASE_URL } from "../../../src/llm/openrouter.js";
import { ConversationSummaryStore } from "../../../src/api/v1/praxia/agent/compaction/conversation-summary-store.js";
import { buildCompactedMessages, scheduleCompaction } from "../../../src/api/v1/praxia/agent/compaction/conversation-context.js";

const NAME = "Paul Lemarchand";
const embed = () => Promise.resolve([0.1, 0.2, 0.3]);
const WORDS = ["bail", "commercial", "résiliation", "préavis", "locataire", "bailleur", "loyers", "expertise", "audience", "conclusions"];

/** Texte fictif d'environ `chars` caractères, différent d'un message à l'autre. */
function prose(seed: number, chars: number): string {
  let out = `Repère ${seed} début. `;
  for (let i = 0; out.length < chars - 30; i++) {
    const w = (k: number) => WORDS[(seed * 7 + i * 3 + k * k) % WORDS.length]!;
    out += i % 12 === 5 ? `M. ${NAME} conteste le ${w(1)}. ` : `Le ${w(1)} et le ${w(2)} relèvent du point ${seed}-${i} du ${w(3)}. `;
  }
  return `${out}Repère ${seed} fin.`;
}

const conversation = (count: number, chars: number) =>
  Array.from({ length: count }, (_, i) => {
    const content = prose(i, chars);
    return { id: `idx-${i}`, role: i % 2 === 0 ? "user" : "assistant", content, texts: [content] };
  });

function freshStore(): ConversationSummaryStore {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id,name,is_seed,created_at) VALUES ('c','T',0,'2026-01-01T00:00:00.000Z')").run();
  db.prepare("INSERT INTO agent_thread (id,cabinet_id,case_id,title,status,pinned,created_at,updated_at) VALUES ('t1','c',NULL,'T','regular',0,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')").run();
  return new ConversationSummaryStore(db);
}

let scanned: string[] = [];
beforeEach(() => {
  scanned = [];
  setGlinerDetector({
    detect: (text) => {
      scanned.push(text);
      const found: PiiEntity[] = [];
      for (let i = text.indexOf(NAME); i >= 0; i = text.indexOf(NAME, i + 1)) {
        found.push({ type: "person_name", method: "gliner", start: i, end: i + NAME.length, value: NAME, confidence: 0.99 });
      }
      return Promise.resolve(found);
    },
  });
});
afterEach(() => setGlinerDetector(null));

interface Sent {
  messages: Array<{ role: string; content: string | Array<{ text: string }> }>;
  [key: string]: unknown;
}
const textOf = (m: Sent["messages"][number]) => (typeof m.content === "string" ? m.content : m.content.map((p) => p.text).join(""));

function setup(answer: (n: number) => { content: string; finish_reason?: string } = (n) => ({ content: `Résumé ${n}`, finish_reason: "stop" })) {
  const bodies: Sent[] = [];
  const llm = new OpenAiCompatLlmClient({
    providerId: "openrouter",
    baseUrl: OPENROUTER_BASE_URL,
    apiKey: "sk-or-test-fictive",
    modelId: "qwen/qwen4-35b-a3b",
    fetch: (_url, init) => {
      bodies.push(JSON.parse(init?.body as string) as Sent);
      const { content, finish_reason } = answer(bodies.length);
      return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason }] }), { headers: { "content-type": "application/json" } }));
    },
  });
  const store = freshStore();
  const state = { inFlight: new Set<string>(), failures: new Set<string>() };
  const cache = createDetectionCache();
  const run = async (messages: ReturnType<typeof conversation>, numCtx: number) => {
    scheduleCompaction({
      ...state, store, llm, embed, model: "m", threadId: "t1", messages, numCtx, systemTokens: 3000, sourcesTokens: 0, masking: { cache },
    });
    await vi.waitFor(() => expect(state.inFlight.size).toBe(0), { timeout: 60_000, interval: 20 });
  };
  const build = (messages: ReturnType<typeof conversation>, numCtx: number) =>
    buildCompactedMessages({ store, embed, threadId: "t1", messages, numCtx, systemTokens: 3000, sourcesTokens: 0 });
  return { bodies, store, state, cache, run, build };
}

describe("80 messages, 640 000 caractères, fenêtre réduite", () => {
  it.each([65_536, 32_768])("%i : aucun message perdu, chaque morceau masqué et sous le plafond", async (numCtx) => {
    const { bodies, store, state, run, build } = setup();
    const messages = conversation(80, 8_000);
    const before = await build(messages, numCtx);
    expect(before.omitted.length).toBeGreaterThan(40);
    expect(before.replacedUpTo).toBeNull();

    await run(messages, numCtx);

    expect(state.failures.size).toBe(0);
    const after = await build(messages, numCtx);
    expect(after.omitted).toEqual([]);
    expect(after.replacedUpTo).toBe(store.getSummary("t1")?.coversUpTo);
    expect(bodies.length).toBeGreaterThan(1);
    expect(bodies.length).toBeLessThanOrEqual(12);
    // Tous les messages sortis de la fenêtre sont passés au résumé, une fois et en entier.
    const sent = bodies.map((b) => textOf(b.messages[1]!)).join("\n");
    const covered = Number(store.getSummary("t1")!.coversUpTo.slice(4));
    for (let i = 0; i <= covered; i++) {
      expect(sent.split(`Repère ${i} début.`)).toHaveLength(2);
      expect(sent).toContain(`Repère ${i} fin.`);
    }
    for (const body of bodies) {
      const raw = JSON.stringify(body);
      expect(raw).not.toContain("Lemarchand");
      expect(raw).toMatch(/⟦E\d+_/u);
      expect(body).toMatchObject({
        max_tokens: Math.min(16_384, numCtx / 4),
        reasoning: { effort: "none" },
        service_tier: "default",
        provider: { data_collection: "deny", zdr: true },
      });
      // Trois caractères par jeton : le morceau et sa réponse tiennent dans la fenêtre (marge pour les codes de masquage).
      expect(body.messages.reduce((n, m) => n + textOf(m).length, 0) / 3).toBeLessThan(numCtx);
    }
    console.info(`fenêtre ${numCtx} : ${bodies.length} morceaux, couvre ${covered + 1} messages, ${countGlinerWindows(scanned.join("\n\n"))} fenêtres de masquage`);
  }, 90_000);

  it("messages déjà analysés dans la conversation : l'analyse n'est pas refaite", async () => {
    const { cache, run, state } = setup();
    const messages = conversation(80, 8_000);
    const send = withPseudonymizedFetch("openrouter", () => Promise.resolve(new Response("{}")), { cache });
    for (const m of messages) {
      await send(`${OPENROUTER_BASE_URL}/chat/completions`, { method: "POST", body: JSON.stringify({ model: "m", messages: [{ role: m.role, content: m.content }] }) });
    }
    scanned = [];
    await run(messages, 65_536);
    expect(state.failures.size).toBe(0);
    expect(scanned.join("").length).toBeLessThan(40_000);
  }, 90_000);
});

describe("message isolé plus long qu'un morceau", () => {
  it("coupé entre deux phrases, jamais dans un nom, et couvert seulement une fois fini", async () => {
    const { bodies, store, run, state } = setup();
    const long = prose(0, 200_000);
    const messages = [{ id: "idx-0", role: "user", content: long, texts: [long] }, ...conversation(3, 200).slice(1)];
    const upsert = vi.spyOn(store, "upsertSummary");
    await run(messages, 65_536);
    expect(state.failures.size).toBe(0);
    expect(bodies.length).toBeGreaterThan(1);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(bodies)).not.toMatch(/Lemarchand|Paul/);
    expect(store.getSummary("t1")?.coversUpTo).toBe("idx-0");
    // Le résumé enregistré est celui du dernier morceau, pas celui d'un message à moitié lu.
    expect(store.getSummary("t1")?.summary).toContain(`Résumé ${bodies.length}`);
  }, 60_000);

  it("impossible à couper proprement : échec signalé, rien n'est envoyé", async () => {
    const { bodies, store, run, state } = setup();
    const blob = "A1".repeat(150_000);
    await run([{ id: "idx-0", role: "user", content: blob, texts: [blob] }, ...conversation(3, 200).slice(1)], 65_536);
    expect(bodies).toHaveLength(0);
    expect(store.getSummary("t1")).toBeNull();
    expect([...state.failures]).toEqual(["t1"]);
  });
});

describe("échec du résumé", () => {
  it.each([
    ["réponse coupée", { content: "Résumé incomplet", finish_reason: "length" }],
    ["réponse vide", { content: " ", finish_reason: "stop" }],
  ])("%s au 3e morceau : les morceaux finis restent, l'échec est retenu, le tour suivant reprend", async (_label, bad) => {
    let broken = true;
    const { bodies, store, run, build, state } = setup((n) => (broken && n === 3 ? bad : { content: `Résumé ${n}`, finish_reason: "stop" }));
    const messages = conversation(80, 8_000);
    await run(messages, 65_536);
    expect([...state.failures]).toEqual(["t1"]);
    expect(store.getSummary("t1")?.summary).toContain("Résumé 2");
    const partial = await build(messages, 65_536);
    expect(partial.omitted.length).toBeGreaterThan(0);
    broken = false;
    await run(messages, 65_536);
    expect(state.failures.size).toBe(0);
    expect((await build(messages, 65_536)).omitted).toEqual([]);
    // Reprise : le premier message n'est pas renvoyé.
    expect(bodies.filter((b) => textOf(b.messages[1]!).includes("Repère 0 début."))).toHaveLength(1);
  }, 90_000);

  it("masquage indisponible : rien ne part, échec retenu", async () => {
    const { bodies, store, run, state } = setup();
    setGlinerDetector(null);
    await run(conversation(80, 8_000), 65_536);
    expect(bodies).toHaveLength(0);
    expect(store.getSummary("t1")).toBeNull();
    expect([...state.failures]).toEqual(["t1"]);
  });
});

it("conversation loin de la fenêtre : aucun appel", async () => {
  const { bodies, run, state } = setup();
  await run(conversation(6, 8_000), 65_536);
  expect(bodies).toHaveLength(0);
  expect(state.failures.size).toBe(0);
});

it("très longue conversation : 12 morceaux au plus par passage, le suivant continue", async () => {
  const { bodies, store, run, state } = setup();
  const messages = conversation(160, 8_000);
  await run(messages, 32_768);
  expect(bodies).toHaveLength(12);
  expect(state.failures.size).toBe(0);
  const first = Number(store.getSummary("t1")!.coversUpTo.slice(4));
  await run(messages, 32_768);
  expect(Number(store.getSummary("t1")!.coversUpTo.slice(4))).toBeGreaterThan(first);
}, 120_000);
