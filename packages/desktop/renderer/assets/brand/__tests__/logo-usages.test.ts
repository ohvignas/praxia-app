// Le logo de la charte remplace partout l'ancien (bouclier, tuile « balance » ou « étincelles » + « Praxia »).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const desktop = resolve(__dirname, "../../../..");
const read = (p: string) => readFileSync(resolve(desktop, p), "utf8");

const USAGES = [
  "renderer/components/onboarding/OnboardingWizard.tsx",
  "renderer/components/layout/TopBar.tsx",
  "renderer/components/alia/AssistantHost.tsx",
  "renderer/components/library/LibraryAssistantTab.tsx",
  "renderer/routes/case-detail/CaseAssistantSurface.tsx",
  "renderer/components/security/LockGate.tsx",
  "renderer/components/licensing/ActivateLicense.tsx",
];

describe("usages du logo", () => {
  it.each(USAGES)("%s : BrandLogo, plus d'ancienne tuile ni de bouclier", (p) => {
    const src = read(p);
    expect(src).toMatch(/<BrandLogo\b/);
    expect(src).not.toMatch(/ShieldCheck/);
    expect(src).not.toMatch(/rounded-md bg-primary text-primary-foreground[^"]*">\s*<(Scale|Sparkles)\b/);
  });

  it("splash (HTML statique) : symbole de la charte en SVG en ligne", () => {
    expect(read("electron/main.ts")).toContain('<svg class="logo" viewBox="0 0 32 32" fill="currentColor" role="img" aria-label="Praxia">');
  });

  it("favicon du renderer : symbole de la charte", () => {
    expect(read("index.html")).toContain('href="./renderer/assets/brand/favicon.svg"');
    expect(read("renderer/assets/brand/favicon.svg")).toContain("M14 6H23V26H20V9H17V26H14V16A5 5 0 0 1 14 6Z");
  });
});
