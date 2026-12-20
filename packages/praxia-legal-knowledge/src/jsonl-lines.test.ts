import { Readable } from "node:stream";

import { describe, expect, it } from "vitest";

import { iterateJsonlLines } from "./jsonl-lines.js";

async function collect(chunks: Array<Buffer | string>): Promise<string[]> {
  const lines: string[] = [];
  for await (const line of iterateJsonlLines(Readable.from(chunks))) {
    lines.push(line);
  }
  return lines;
}

describe("iterateJsonlLines", () => {
  it("ne coupe PAS sur U+2028 / U+2029 (regression Node >= 24 / Electron >= 41)", async () => {
    // U+2028 (LINE SEPARATOR) et U+2029 (PARAGRAPH SEPARATOR) sont valides dans
    // une chaine JSON ; readline de Node 24 les traitait comme des fins de ligne.
    const text = "alpha beta gamma";
    const record = JSON.stringify({ id: "x", text });
    const lines = await collect([`${record}\n`]);
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]!) as { text: string };
    expect(parsed.text).toBe(text);
  });

  it("decoupe sur \\n et conserve l'ordre", async () => {
    const lines = await collect(['{"a":1}\n{"b":2}\n{"c":3}\n']);
    expect(lines).toEqual(['{"a":1}', '{"b":2}', '{"c":3}']);
  });

  it("retire un \\r final (\\r\\n) mais ne decoupe pas sur un \\r isole", async () => {
    // "a\rb\r\nc\n" -> ["a\rb", "c"] : le \r\n termine la ligne (\r retire),
    // le \r isole entre a et b reste dans la ligne (pas une coupure).
    expect(await collect(["a\rb\r\nc\n"])).toEqual(["a\rb", "c"]);
  });

  it("emet la derniere ligne sans \\n final", async () => {
    expect(await collect(['{"a":1}\n{"b":2}'])).toEqual(['{"a":1}', '{"b":2}']);
  });

  it("recolle un caractere UTF-8 multi-octets a cheval sur deux chunks", async () => {
    // "e accent" = 0xC3 0xA9 ; on coupe entre les deux octets.
    const lines = await collect([
      Buffer.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xc3]),
      Buffer.from([0xa9, 0x22, 0x7d, 0x0a]),
    ]);
    expect(lines).toEqual(['{"a":"é"}']);
  });
});
