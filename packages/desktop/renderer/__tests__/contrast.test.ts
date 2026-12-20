import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../index.css"), "utf8");

type Hsl = readonly [h: number, s: number, l: number];

/** Valeur d'un token `--nom: H S% L%;` dans le bloc `:root` ou `.dark` de index.css. */
function token(block: "root" | "dark", name: string): Hsl {
  const re = block === "root" ? /:root\s*{([^}]*)}/ : /\.dark\s*{([^}]*)}/;
  const body = re.exec(css)?.[1] ?? "";
  const m = new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%;`).exec(body);
  if (!m) throw new Error(`token --${name} introuvable dans ${block}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function channelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance([h, s, l]: Hsl): number {
  const sat = s / 100;
  const light = l / 100;
  const a = sat * Math.min(light, 1 - light);
  const k = (n: number) => (n + h / 30) % 12;
  const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return 0.2126 * channelToLinear(f(0)) + 0.7152 * channelToLinear(f(8)) + 0.0722 * channelToLinear(f(4));
}

/** Rapport de contraste WCAG entre deux couleurs HSL quelconques. */
export function contrastRatioHsl(a: Hsl, b: Hsl): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Cas particulier des gris (teinte 0, saturation 0) : seules les luminosités comptent. */
export function contrastRatioHslGray(l1: number, l2: number): number {
  return contrastRatioHsl([0, 0, l1], [0, 0, l2]);
}

describe("contraste des textes secondaires (≥ 4,5:1)", () => {
  it("--muted-foreground vaut 40 % en clair et 71 % en sombre", () => {
    expect(token("root", "muted-foreground")).toEqual([0, 0, 40]);
    expect(token("dark", "muted-foreground")).toEqual([0, 0, 71]);
  });

  it.each([
    [40, 96],
    [40, 100],
    [71, 27],
    [71, 20],
    [71, 14],
  ])("muted-foreground %i%% sur %i%% ≥ 4,5:1", (fg, bg) => {
    expect(contrastRatioHslGray(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("--destructive lisible comme texte d'erreur", () => {
  it.each(["background", "card", "popover"])("sombre : texte destructive sur --%s ≥ 4,5:1", (surface) => {
    expect(contrastRatioHsl(token("dark", "destructive"), token("dark", surface))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["background", "card", "popover"])("clair : texte destructive sur --%s ≥ 4,5:1", (surface) => {
    expect(contrastRatioHsl(token("root", "destructive"), token("root", surface))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["root", "dark"] as const)("%s : le bouton destructive reste lisible (texte sur fond) ≥ 4,5:1", (block) => {
    expect(
      contrastRatioHsl(token(block, "destructive-foreground"), token(block, "destructive")),
    ).toBeGreaterThanOrEqual(4.5);
  });
});
