import { describe, it, expect } from "vitest";
import { formatCtxK } from "../context-length-stops";
import { formatContextLabel } from "@/components/assistant-ui/context-label";

describe("formatCtxK : seul formatage des tokens/contexte, base 1024 partout", () => {
  it("crans ronds : 8192 → 8k, 65536 → 64k, 131072 → 128k, 262144 → 256k", () => {
    expect(formatCtxK(8192)).toBe("8k");
    expect(formatCtxK(65_536)).toBe("64k");
    expect(formatCtxK(131_072)).toBe("128k");
    expect(formatCtxK(262_144)).toBe("256k");
  });

  it("petites valeurs (jauge) : 512 → 512, 1536 → 1.5k, 8400 → 8.2k", () => {
    expect(formatCtxK(512)).toBe("512");
    expect(formatCtxK(1536)).toBe("1.5k");
    expect(formatCtxK(8400)).toBe("8.2k");
  });

  it("jauge et en-têtes disent la même chose (64k, jamais 66k)", () => {
    expect(formatContextLabel(65_536)).toBe(`${formatCtxK(65_536)} contexte`);
  });
});
