import sanitizeHtml from "sanitize-html";

// Sanitise le HTML entrant d'un email : anti-XSS + blocage des images
// distantes par défaut (les pixels de tracking violent la confidentialité).
// PAS de `style` : `background:url(...)` rechargerait des ressources distantes.
// Le renderer pourra réafficher les images via data-blocked-src sur action user.
export function sanitizeIncomingHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img"]),
    allowedAttributes: {
      // `style` réautorisé : le corps email est rendu dans une <iframe sandbox>
      // avec CSP `default-src 'none'` (cf. Conversation.tsx) → un `background:url()`
      // distant ne charge RIEN. Les <img> distantes restent neutralisées ci-dessous.
      "*": ["style", "class", "align", "dir"],
      a: ["href", "name", "target", "rel"],
      img: ["alt", "width", "height", "data-blocked-src"],
    },
    allowedSchemes: ["https", "http", "mailto", "cid"],
    transformTags: {
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer" } }),
      img: (tagName, attribs) => {
        const src = attribs.src ?? "";
        const next: Record<string, string> = { ...attribs };
        delete next.src;
        // Images distantes neutralisées : on garde l'URL dans data-blocked-src
        // (encodée → ne charge rien) pour réaffichage opt-in. http(s) ET
        // protocol-relative `//cdn…` (fréquent en email) → préfixé https:.
        // Les images inline `cid:` (pièces jointes) ne sont pas gérées ici.
        let remote: string | null = null;
        if (/^https?:\/\//i.test(src)) remote = src;
        else if (/^\/\//.test(src)) remote = `https:${src}`;
        if (remote) next["data-blocked-src"] = encodeURIComponent(remote);
        return { tagName, attribs: next };
      },
    },
  });
}
