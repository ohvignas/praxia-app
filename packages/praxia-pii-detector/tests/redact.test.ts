import { describe, expect, it } from "vitest";
import { redact } from "../src/redact.js";
import type { PiiEntity } from "../src/types.js";

function makeEntity(
  type: PiiEntity["type"],
  value: string,
  start: number,
  end: number,
): PiiEntity {
  return { type, method: "regex", value, start, end, confidence: 1 };
}

describe("redact", () => {
  it("replaces a single email", () => {
    const text = "Contact : a@b.io merci";
    const e = makeEntity("email", "a@b.io", 10, 16);
    const { redactedText, tokenMap } = redact(text, [e]);
    expect(redactedText).toBe("Contact : [email 1] merci");
    expect(tokenMap.get("[email 1]")).toBe("a@b.io");
  });

  it("re-uses the same token when the same value appears twice", () => {
    const text = "Dupont vu ; ensuite Dupont revu";
    const e1 = makeEntity("person_name", "Dupont", 0, 6);
    const e2 = makeEntity("person_name", "Dupont", 20, 26);
    const { redactedText } = redact(text, [e1, e2]);
    expect(redactedText).toBe("[personne 1] vu ; ensuite [personne 1] revu");
  });

  it("increments counters per type, not globally", () => {
    const text = "X X Y Y Z";
    const ent: PiiEntity[] = [
      makeEntity("person_name", "X", 0, 1),
      makeEntity("address", "X", 2, 3),
      makeEntity("phone", "Y", 4, 5),
      makeEntity("phone", "Y", 6, 7),
      makeEntity("email", "Z", 8, 9),
    ];
    const { redactedText } = redact(text, ent);
    expect(redactedText).toBe("[personne 1] [adresse 1] [téléphone 1] [téléphone 1] [email 1]");
  });

  it("handles empty entities list", () => {
    const text = "Aucun PII ici";
    const { redactedText, tokenMap } = redact(text, []);
    expect(redactedText).toBe(text);
    expect(tokenMap.size).toBe(0);
  });

  it("preserves text between entities", () => {
    const text = "Avant ABC milieu DEF fin";
    const ent = [makeEntity("email", "ABC", 6, 9), makeEntity("email", "DEF", 17, 20)];
    const { redactedText } = redact(text, ent);
    expect(redactedText).toBe("Avant [email 1] milieu [email 2] fin");
  });

  it("skips residual overlapping entities", () => {
    const text = "abc@example.com";
    const ent = [
      makeEntity("email", "abc@example.com", 0, 15),
      makeEntity("person_name", "abc", 0, 3),
    ];
    const { redactedText, tokenMap } = redact(text, ent);
    expect(redactedText).toBe("[email 1]");
    expect(tokenMap.has("[personne 1]")).toBe(false);
  });
});
