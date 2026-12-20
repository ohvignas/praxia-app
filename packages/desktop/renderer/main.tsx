import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { purgeLegacyGenerationStorage } from "./lib/generation-memory";
// Mode aperçu navigateur (dev Vite seulement, sans pont natif, sur demande explicite) : docs/dev/apercu-navigateur.md.
if (import.meta.env.DEV) await import("./apercu/amorcage").then((m) => m.amorcerApercu());

// Anciennes analyses et brouillons gardés en clair par les versions précédentes.
purgeLegacyGenerationStorage();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
