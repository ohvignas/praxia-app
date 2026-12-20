import { describe, it, expect } from "vitest";
import { rendererCsp } from "../electron/csp";

// Photograph C-32 :
//   avant : prod ET dev avaient `style-src 'self' 'unsafe-inline'`
//   après : prod = `style-src 'self'` (nonce optionnel) ; dev inchangé (Vite)

describe("rendererCsp", () => {
  it("dev autorise Vite (ws + localhost), prod non", () => {
    const dev = rendererCsp({ isDev: true, backendPort: 3001 });
    expect(dev).toContain("default-src 'self'");
    expect(dev).toContain("connect-src");
    expect(dev).toContain("http://localhost:3001");
    expect(dev).toContain("ws://localhost:5173");
    const prod = rendererCsp({ isDev: false, backendPort: 3001 });
    expect(prod).toContain("default-src 'self'");
    expect(prod).not.toContain("ws://localhost:5173");
  });

  it("autorise les object URLs blob: en image (visionneuse PDF in-app)", () => {
    // PdfViewer.tsx récupère chaque page rendue côté serveur avec le bearer
    // header puis fait `URL.createObjectURL(blob)` (URL `blob:`) en <img src>
    // pour ne pas fuiter le token dans l'URL. Sans `blob:` dans `img-src`, la
    // CSP bloque l'image → page blanche / icône cassée.
    for (const csp of [rendererCsp({ isDev: true, backendPort: 3001 }), rendererCsp({ isDev: false, backendPort: 3001 })]) {
      expect(csp).toMatch(/img-src[^;]*\bblob:/);
    }
  });

  it("autorise l'iframe srcdoc du corps d'email (frame-src 'self', pas 'none')", () => {
    // `frame-src 'none'` bloquerait l'<iframe srcDoc sandbox> du rendu email.
    for (const csp of [rendererCsp({ isDev: true, backendPort: 3001 }), rendererCsp({ isDev: false, backendPort: 3001 })]) {
      expect(csp).toContain("frame-src 'self'");
      expect(csp).not.toContain("frame-src 'none'");
    }
  });

  it("CSP prod autorise 'wasm-unsafe-eval' et worker-src 'self' blob:", () => {
    const prod = rendererCsp({ isDev: false, backendPort: 3001 });
    expect(prod).toMatch(/script-src[^;]*'self'[^;]*'wasm-unsafe-eval'/);
    expect(prod).not.toMatch(/script-src[^;]*'unsafe-eval'/);
    expect(prod).toMatch(/(?:^|;\s*)worker-src 'self' blob:(?:;|$)/);
  });

  it("prod n'a plus style-src 'unsafe-inline' (CSS Vite extraits)", () => {
    const prod = rendererCsp({ isDev: false, backendPort: 3001 });
    expect(prod).toMatch(/(?:^|;\s*)style-src 'self'(?:;|$)/);
    expect(prod).not.toMatch(/(?:^|;\s*)style-src [^;]*'unsafe-inline'/);
    expect(prod).not.toContain("style-src 'self' 'unsafe-inline'");
  });

  it("prod + nonce → style-src 'self' 'nonce-…' sans unsafe-inline", () => {
    const prod = rendererCsp({ isDev: false, backendPort: 3001, nonce: "c32test" });
    expect(prod).toContain("style-src 'self' 'nonce-c32test'");
    expect(prod).not.toMatch(/(?:^|;\s*)style-src [^;]*'unsafe-inline'/);
  });

  it("dev garde style-src unsafe-inline pour le HMR Vite", () => {
    const dev = rendererCsp({ isDev: true, backendPort: 3001 });
    expect(dev).toContain("style-src 'self' 'unsafe-inline'");
  });

  it("propage extraConnectOrigins (Praxia Link) en prod", () => {
    const prod = rendererCsp({
      isDev: false,
      backendPort: 3001,
      extraConnectOrigins: ["https://192.168.1.50:8443"],
    });
    expect(prod).toContain("https://192.168.1.50:8443");
    expect(prod).not.toContain("ws://localhost:5173");
  });

  it("connect-src suit le port backend réel (port dynamique), sans 3001 en dur", () => {
    for (const isDev of [true, false]) {
      const csp = rendererCsp({ isDev, backendPort: 49152 });
      expect(csp).toContain("http://127.0.0.1:49152");
      expect(csp).toContain("http://localhost:49152");
      expect(csp).not.toContain(":3001");
    }
  });
});
