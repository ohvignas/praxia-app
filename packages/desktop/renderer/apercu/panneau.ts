// Petit panneau flottant « Aperçu » (mode aperçu seulement) : changer de scénario, d'étape et de thème sans retaper
// l'URL, verrouiller la session (Touch ID simulé), lancer le contrôle de mise en page. DOM simple, hors de l'arbre React
// de l'app ; marqué `data-apercu-panneau` pour être ignoré par le contrôle de mise en page.

import { NOMS_SCENARIOS, SCENARIOS, type NomScenario } from "./scenarios";
import { ETAPES_ACCUEIL } from "./pilote-accueil";
import { controlerMiseEnPage } from "./controle-mise-en-page";

export interface ActionsPanneau {
  scenario: NomScenario;
  verrouiller(): void;
}

function changerUrl(modif: (p: URLSearchParams) => void) {
  const p = new URLSearchParams(window.location.search);
  modif(p);
  p.set("apercu", "1");
  window.location.href = `${window.location.pathname}?${p.toString()}${window.location.hash}`;
}

export function monterPanneau(actions: ActionsPanneau): HTMLElement {
  const hote = document.createElement("div");
  hote.setAttribute("data-apercu-panneau", "");
  hote.style.cssText =
    "position:fixed;right:0;top:50%;transform:translateY(-50%);z-index:2147483647;font:12px/1.4 system-ui,sans-serif;";
  const racine = hote.attachShadow({ mode: "open" });
  const p = new URLSearchParams(window.location.search);
  const etape = p.get("etape") ?? "";
  const sombre = document.documentElement.classList.contains("dark");
  racine.innerHTML = `
    <style>
      .onglet{all:unset;cursor:pointer;writing-mode:vertical-rl;background:#5b21b6;color:#fff;padding:10px 6px;border-radius:6px 0 0 6px;font-weight:600;letter-spacing:.04em;min-width:24px;text-align:center}
      .carte{display:none;background:#fff;color:#111;border:1px solid #ccc;border-right:0;border-radius:8px 0 0 8px;padding:10px;width:240px;box-shadow:0 4px 18px rgba(0,0,0,.18)}
      :host([ouvert]) .carte{display:block} :host([ouvert]) .onglet{display:none}
      label{display:block;margin:6px 0 2px;font-weight:600} select,button{width:100%;min-height:28px;font:inherit;margin-bottom:4px}
      .ligne{display:flex;gap:4px} .ligne button{flex:1} pre{max-height:180px;overflow:auto;font-size:10px;background:#f4f4f5;padding:6px;white-space:pre-wrap}
      .desc{color:#555;margin:2px 0 6px}
    </style>
    <button class="onglet" id="ouvrir" title="Mode aperçu (simulation)">Aperçu</button>
    <div class="carte">
      <div class="ligne"><strong style="flex:1">Mode aperçu</strong><button id="fermer" style="width:auto;flex:0">×</button></div>
      <label for="scn">Scénario</label>
      <select id="scn"></select>
      <div class="desc" id="desc"></div>
      <label for="etp">Étape de l'accueil</label>
      <select id="etp"></select>
      <div class="ligne"><button id="clair">Clair</button><button id="sombre">Sombre</button></div>
      <button id="verrou">Verrouiller (Touch ID simulé)</button>
      <button id="controle">Contrôle de mise en page</button>
      <pre id="sortie" hidden></pre>
    </div>`;
  const $ = (id: string) => racine.getElementById(id) as HTMLElement;
  // Parties variables construites par le DOM (jamais par innerHTML : `etape` vient de l'URL).
  const option = (valeur: string, texte: string, choisi: boolean) => {
    const o = document.createElement("option");
    o.value = valeur;
    o.textContent = texte;
    o.selected = choisi;
    return o;
  };
  $("scn").append(...NOMS_SCENARIOS.map((n) => option(n, n, n === actions.scenario)));
  $("desc").textContent = SCENARIOS[actions.scenario].description;
  $("etp").append(option("", "(début)", etape === ""), ...ETAPES_ACCUEIL.map((e, i) => option(e, `${i + 1}. ${e}`, e === etape)));
  $("ouvrir").onclick = () => hote.setAttribute("ouvert", "");
  $("fermer").onclick = () => hote.removeAttribute("ouvert");
  ($("scn") as HTMLSelectElement).onchange = (e) =>
    changerUrl((q) => {
      q.set("scenario", (e.target as HTMLSelectElement).value);
    });
  ($("etp") as HTMLSelectElement).onchange = (e) =>
    changerUrl((q) => {
      const v = (e.target as HTMLSelectElement).value;
      if (v) q.set("etape", v);
      else q.delete("etape");
    });
  $("clair").onclick = () => changerUrl((q) => q.set("theme", "clair"));
  $("sombre").onclick = () => changerUrl((q) => q.set("theme", "sombre"));
  $(sombre ? "sombre" : "clair").style.fontWeight = "700";
  $("verrou").onclick = () => actions.verrouiller();
  $("controle").onclick = () => {
    const r = controlerMiseEnPage();
    const out = $("sortie");
    out.hidden = false;
    out.textContent = JSON.stringify(r, null, 1);
  };
  document.body.appendChild(hote);
  return hote;
}
