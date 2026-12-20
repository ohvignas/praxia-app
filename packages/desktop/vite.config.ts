import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
// Mode navigateur partagé (dev-app, banc procès) : PRAXIA_VITE_FS_STRICT=1 borne ce que `/@fs/` sert (une seule
// implémentation : vite.fs-policy.mjs, refus + chemin réel). Sans la variable, le dev normal est inchangé.
import { fsDuRenderer, gardeFsReelle } from "./vite.fs-policy.mjs";

// Build le renderer (UI Praxia) vers `dist/` — embarqué par Electron au build.
export default defineConfig({
  root: ".",
  base: "./",
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "renderer"),
      // `@ai-sdk/mcp` (transitif de `ai`) importe child_process (spawn) pour son
      // client MCP stdio — Node-only, jamais utilisé au renderer. On le stube
      // pour que la build prod navigateur ne tente pas de bundler child_process.
      "child_process": path.resolve(__dirname, "renderer/stubs/child_process.ts"),
      "node:child_process": path.resolve(__dirname, "renderer/stubs/child_process.ts"),
    },
    // react-pdf pulls its own copy through pnpm — force a single React instance
    // (otherwise hooks throw "Invalid hook call").
    dedupe: ["react", "react-dom", "scheduler"],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: "./index.html",
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    // PRAXIA_VITE_FS_STRICT=1 : /@fs/ borné à packages/desktop, ses dépendances workspace et au magasin pnpm
    // (node_modules/.pnpm, sans .pnpm/node_modules) ; sinon défaut.
    fs: fsDuRenderer(process.env, __dirname),
  },
  // transformers.js (local Whisper) ships large WASM/ONNX assets and loads its
  // runtime from a CDN at call time — don't pre-bundle it. It's dynamically
  // imported only when the user dictates, so it stays out of the main chunk.
  optimizeDeps: {
    exclude: ["@huggingface/transformers"],
  },
  // Banc procès (PRAXIA_BANC_LIENS_INERTES=1, posée par le banc) : liens externes en texte (renderer/lib/liens-inertes.ts).
  // Sans la variable, rien n'est défini : liensInertes() reste faux.
  ...(process.env.PRAXIA_BANC_LIENS_INERTES === "1" ? { define: { __PRAXIA_BANC_LIENS_INERTES__: "true" } } : {}),
  // PRAXIA_VITE_FS_STRICT=1 : chemin réel (liens résolus) jugé avant vite ; aucun plugin ajouté sans la variable.
  plugins: [react(), ...gardeFsReelle(process.env, __dirname)],
});
