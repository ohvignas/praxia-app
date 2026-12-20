import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LienExterne } from "../renderer/components/liens/LienExterne";
import { estLienExterne, liensInertes, neutraliserLiensHtml } from "../renderer/lib/liens-inertes";
import { buildEmailSrcdoc } from "../renderer/routes/inbox/email-html";

const g = globalThis as { __PRAXIA_BANC_LIENS_INERTES__?: boolean };
afterEach(() => {
  delete g.__PRAXIA_BANC_LIENS_INERTES__;
});
const lien = (href: string, texte: string) =>
  renderToStaticMarkup(
    createElement(
      LienExterne,
      { href, target: "_blank", rel: "noreferrer", className: "aui-md-a" },
      texte,
    ),
  );

describe("liens inertes du banc (PRAXIA_BANC_LIENS_INERTES)", () => {
  it("sans la variable : liens inchangés (réponses, Réglages, courriels)", () => {
    expect(liensInertes()).toBe(false);
    expect(lien("https://www.legifrance.gouv.fr/", "Légifrance")).toBe(
      '<a class="aui-md-a" href="https://www.legifrance.gouv.fr/" target="_blank" rel="noreferrer">Légifrance</a>',
    );
    expect(lien("#piece-2", "pièce 2")).toBe(
      '<a class="aui-md-a" href="#piece-2" target="_blank" rel="noreferrer">pièce 2</a>',
    );
    const doc = buildEmailSrcdoc('<p><a href="https://exemple.test/x">ici</a></p>', false);
    expect(doc).toContain('<a href="https://exemple.test/x">ici</a>');
    expect(doc).toContain('<base target="_blank">');
  });

  it("avec la variable : texte + adresse affichée, aucun <a>, aucune cible", () => {
    g.__PRAXIA_BANC_LIENS_INERTES__ = true;
    const html = lien("https://www.legifrance.gouv.fr/", "Légifrance");
    expect(html).not.toMatch(/<a\b|href=|target=/);
    expect(html).toContain("Légifrance");
    expect(html).toContain("(https://www.legifrance.gouv.fr/)");
    expect(lien("https://x.test/", "https://x.test/")).not.toContain("(https://x.test/)");
    // Liens internes (ancres, chemins relatifs) : cliquables, mais sans target (pas de nouvelle fenêtre ni d'onglet hors
    // du suivi de la garde).
    expect(lien("#piece-2", "pièce 2")).toBe(
      '<a class="aui-md-a" href="#piece-2" rel="noreferrer">pièce 2</a>',
    );
    for (const h of [
      "mailto:a@b.test",
      "data:text/html,x",
      "//evil.test/",
      "javascript:alert(1)",
      "/\\exemple.com",
      "\\\\exemple.com",
      "java\tscript:alert(1)",
      " HTTPS://x.test/",
      "https:exemple.com",
      "http://[::1]:5182/",
    ]) {
      expect(estLienExterne(h), JSON.stringify(h)).toBe(true);
    }
    // Même origine que la page (chemins relatifs, ancres) : liens internes.
    for (const h of ["#n", "pieces/x.pdf", "/reglages", "?q=1"])
      expect(estLienExterne(h), h).toBe(false);
  });

  it("courriels : liens neutralisés, <base target> retiré, adresse échappée", () => {
    g.__PRAXIA_BANC_LIENS_INERTES__ = true;
    const doc = buildEmailSrcdoc(
      '<base href="https://x.test/"><p><a href="https://exemple.test/x?a=1&amp;b=2" target="_blank">ici</a> et <A HREF=\'mailto:a@b.test\'>écrire</A> <a href="#n">note</a></p><map><area href="https://y.test/"></map>',
      false,
    );
    expect(doc).not.toMatch(/<a\b|<base\b|<area\b|target=/i);
    expect(doc).toContain(
      'ici <span class="lien-inerte-adresse">(https://exemple.test/x?a=1&amp;b=2)</span>',
    );
    expect(doc).toContain("(mailto:a@b.test)");
    expect(neutraliserLiensHtml("<a href='https://x.test/\"<b>'>t</a>")).toBe(
      '<span class="lien-inerte">t <span class="lien-inerte-adresse">(https://x.test/&quot;&lt;b&gt;)</span></span>',
    );
  });

  it("courriels en mode banc : « Afficher les images » ne charge aucune image distante ; bouton masqué", () => {
    const html =
      '<p><img data-blocked-src="https%3A%2F%2Ftraceur.test%2Fp.gif"><span style="background:url(https://traceur.test/f.png)">x</span></p>';
    expect(buildEmailSrcdoc(html, true)).toContain('src="https://traceur.test/p.gif"');
    g.__PRAXIA_BANC_LIENS_INERTES__ = true;
    const doc = buildEmailSrcdoc(html, true);
    expect(doc).not.toContain('src="https://traceur.test');
    const csp = /Content-Security-Policy" content="([^"]*)"/.exec(doc)?.[1] ?? "";
    expect(csp).not.toMatch(/https?:/);
    expect(csp).toContain("img-src data: blob:");
    const R = join(import.meta.dirname, "..", "renderer", "routes", "inbox");
    for (const f of ["Conversation.tsx", "EmailBody.tsx"]) {
      expect(readFileSync(join(R, f), "utf8"), f).toMatch(
        /!liensInertes\(\) && !showImages && hasRemoteVisuals/,
      );
    }
    expect(readFileSync(join(R, "Conversation.tsx"), "utf8")).toMatch(
      /demandeImages && !liensInertes\(\)/,
    );
  });

  it("réponses, sources, recherche web et Réglages passent par LienExterne ; le portail ne s'ouvre pas", () => {
    const R = join(import.meta.dirname, "..", "renderer");
    for (const f of [
      "components/assistant-ui/markdown-text.tsx",
      "components/citations/SourcedMarkdown.tsx",
      "components/assistant-ui/tools/WebSearchToolUI.tsx",
      "routes/settings/WebSearchSection.tsx",
      "routes/settings/OnlineModelSection.tsx",
    ]) {
      const src = readFileSync(join(R, f), "utf8");
      expect(src, f).toContain("<LienExterne");
      expect(src, f).not.toMatch(/<a\s[^>]*href=\{?["h]/);
    }
    expect(readFileSync(join(R, "routes/settings/StorageSection.tsx"), "utf8")).toMatch(
      /liensInertes\(\)/,
    );
    expect(readFileSync(join(R, "routes/inbox/Conversation.tsx"), "utf8")).toMatch(
      /neutraliserLiensHtml/,
    );
  });

  it("vite.config.ts : la constante n'est définie qu'avec PRAXIA_BANC_LIENS_INERTES=1", async () => {
    const charger = async (valeur: string | undefined) => {
      const avant = process.env.PRAXIA_BANC_LIENS_INERTES;
      if (valeur === undefined) delete process.env.PRAXIA_BANC_LIENS_INERTES;
      else process.env.PRAXIA_BANC_LIENS_INERTES = valeur;
      try {
        const { loadConfigFromFile } = await import("vite");
        return (
          await loadConfigFromFile(
            { command: "serve", mode: "development" },
            join(import.meta.dirname, "..", "vite.config.ts"),
          )
        )?.config;
      } finally {
        if (avant === undefined) delete process.env.PRAXIA_BANC_LIENS_INERTES;
        else process.env.PRAXIA_BANC_LIENS_INERTES = avant;
      }
    };
    expect((await charger("1"))?.define).toEqual({ __PRAXIA_BANC_LIENS_INERTES__: "true" });
    expect((await charger(undefined))?.define).toBeUndefined();
    expect((await charger("0"))?.define).toBeUndefined();
  });
});
