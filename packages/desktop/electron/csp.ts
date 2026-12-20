// CSP appliquée au renderer via onHeadersReceived (un seul endroit — pas de
// meta http-equiv qui se battrait avec le header).
//
// Dev : `style-src`/`script-src` gardent `'unsafe-inline'` (Vite HMR injecte
// des <style> et du JS). Prod : CSS Vite extraits → `style-src 'self'` sans
// `'unsafe-inline'`. Un `nonce` optionnel ajoute `'nonce-…'` si un écran
// futur injecte un <style> signé.
// Le corps des emails est rendu dans une <iframe sandbox> avec sa propre CSP
// `default-src 'none'` (cf. Conversation).

export interface RendererCspOptions {
  isDev: boolean;
  /** Port réel du backend local (choisi au démarrage, cf. backend-port.ts). */
  backendPort: number;
  nonce?: string;
  extraConnectOrigins?: string[];
}

export function rendererCsp(options: RendererCspOptions): string {
  const { isDev, backendPort, nonce, extraConnectOrigins = [] } = options;
  const extra = extraConnectOrigins.length ? ` ${extraConnectOrigins.join(" ")}` : "";
  const backend = `http://localhost:${backendPort} http://127.0.0.1:${backendPort}`;
  const connect = isDev
    ? `connect-src 'self' ${backend} ws://localhost:5173 ws://127.0.0.1:5173${extra}`
    : `connect-src 'self' ${backend}${extra}`;
  // `'wasm-unsafe-eval'` : la dictée (transformers/onnxruntime) instancie du WebAssembly ;
  // sans lui, la CSP bloque `WebAssembly.instantiate`. N'autorise PAS `eval()` JS.
  const script = isDev
    ? "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'"
    : "script-src 'self' 'wasm-unsafe-eval'";
  const style = isDev
    ? "style-src 'self' 'unsafe-inline'"
    : nonce
      ? `style-src 'self' 'nonce-${nonce}'`
      : "style-src 'self'";
  return [
    "default-src 'self'",
    // `blob:` : la visionneuse PDF in-app (PdfViewer) récupère chaque page
    // rendue côté serveur avec le bearer header puis l'affiche via
    // `URL.createObjectURL(blob)` (URL `blob:`) pour ne pas fuiter le token dans
    // l'URL. Sûr : un `blob:` ne référence que des données déjà détenues par le
    // renderer (créées par la page), pas une ressource externe.
    "img-src 'self' data: blob:",
    style,
    "font-src 'self' data:",
    script,
    // Workers de la dictée (bundle same-origin ou `blob:` créé par la lib).
    "worker-src 'self' blob:",
    connect,
    // L'app n'a qu'une iframe : le corps d'email (`<iframe srcDoc sandbox="">`,
    // cf. Conversation.tsx). Les iframes `srcdoc` sont régies par `frame-src` :
    // `'none'` les BLOQUE → corps d'email blanc dans l'app packagée (où la CSP
    // est réellement appliquée ; jsdom ne l'applique pas, d'où l'angle mort des
    // tests). `'self'` les autorise sans ouvrir aux frames externes (il n'y en a
    // aucune). L'iframe reste isolée par `sandbox=""` + sa propre CSP `default-src 'none'`.
    "frame-src 'self'",
  ].join("; ");
}
