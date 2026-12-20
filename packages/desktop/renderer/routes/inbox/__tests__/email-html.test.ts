import { describe, it, expect } from "vitest";
import { buildEmailSrcdoc, restoreRemoteImages, normalizeContentId, extractEmailBodyHtml } from "../email-html";

describe("email-html", () => {
  it("restaure les images distantes neutralisées", () => {
    const enc = encodeURIComponent("https://cdn.example/logo.png");
    const html = `<img data-blocked-src="${enc}" alt="logo">`;
    expect(restoreRemoteImages(html)).toContain('src="https://cdn.example/logo.png"');
  });

  it("injecte des styles responsive dans le srcdoc", () => {
    const doc = buildEmailSrcdoc("<p>Hi</p>", true);
    expect(doc).toContain("max-width: 100%");
    expect(doc).toContain("Content-Security-Policy");
    expect(doc).toContain("img-src data: blob: https: http:");
    expect(doc).toContain("Hi");
  });

  it("normalise les Content-ID", () => {
    expect(normalizeContentId("<logo@x>")).toBe("logo@x");
  });

  it("extrait le contenu body d'un document HTML complet", () => {
    const full =
      '<!DOCTYPE html><html><head><title>x</title></head><body><p>Contenu</p></body></html>';
    expect(extractEmailBodyHtml(full)).toBe("<p>Contenu</p>");
  });
});
