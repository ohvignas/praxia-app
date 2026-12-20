import { describe, it, expect } from "vitest";
import { sanitizeIncomingHtml } from "../../src/email/sanitize.js";

describe("sanitizeIncomingHtml", () => {
  it("supprime <script>", () => {
    expect(sanitizeIncomingHtml('<p>hi</p><script>alert(1)</script>')).not.toContain("script");
  });
  it("supprime les handlers onclick", () => {
    expect(sanitizeIncomingHtml('<a href="#" onclick="x()">x</a>')).not.toContain("onclick");
  });
  it("neutralise les images distantes en data-blocked-src", () => {
    const out = sanitizeIncomingHtml('<img src="http://tracker.example/p.gif">');
    expect(out).not.toContain('src="http://tracker.example');
    expect(out).toContain("data-blocked-src");
  });
  it("conserve le texte et les liens http(s)", () => {
    const out = sanitizeIncomingHtml('<p>Bonjour <a href="https://x.fr">lien</a></p>');
    expect(out).toContain("Bonjour");
    expect(out).toContain('href="https://x.fr"');
  });
  it("conserve l'attribut style (isolation réseau portée par l'iframe), mais bloque toujours les images distantes", () => {
    const out = sanitizeIncomingHtml('<div style="color:red;background:url(http://tracker/x.png)">x</div><img src="http://tracker/p.gif">');
    expect(out).toContain("style=");
    expect(out).toContain("color:red");
    expect(out).not.toContain('src="http://tracker');
    expect(out).toContain("data-blocked-src");
  });
});
