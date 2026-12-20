// packages/desktop/renderer/lib/agents/node-config.ts
import type { AgentNodeKind } from "./graph";

export type FieldType = "text" | "textarea" | "select" | "number";
export interface ConfigField {
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  help?: string;
  default?: string | number;
}
export interface NodeConfigSchema {
  kind: AgentNodeKind;
  fields: ConfigField[];
  /** Construit le résumé une-ligne affiché sur le node + la carte. */
  summary: (config: Record<string, unknown>) => string;
}

const FREQ = [
  { value: "hourly", label: "Toutes les heures" },
  { value: "daily", label: "Chaque jour" },
  { value: "weekly", label: "Chaque semaine" },
  { value: "monthly", label: "Chaque mois" },
];

export const NODE_CONFIG_SCHEMAS: Record<string, NodeConfigSchema> = {
  // Déclencheurs
  cron: {
    kind: "trigger",
    fields: [
      { key: "frequency", label: "Fréquence", type: "select", options: FREQ, default: "weekly" },
      { key: "day", label: "Jour (si hebdo)", type: "select", default: "fri", options: [
        { value: "mon", label: "Lundi" }, { value: "tue", label: "Mardi" }, { value: "wed", label: "Mercredi" },
        { value: "thu", label: "Jeudi" }, { value: "fri", label: "Vendredi" }, { value: "sat", label: "Samedi" }, { value: "sun", label: "Dimanche" },
      ] },
      { key: "time", label: "Heure", type: "text", placeholder: "07:00", default: "07:00" },
    ],
    summary: (c) => (c.frequency ? `${String(c.frequency)} · ${String(c.time ?? "heure non définie")}` : "Non configuré"),
  },
  email: {
    kind: "trigger",
    fields: [
      { key: "account", label: "Compte", type: "select", default: "outlook", options: [
        { value: "outlook", label: "Outlook" }, { value: "rpva", label: "RPVA" } ] },
      { key: "from_filter", label: "Filtre expéditeur (optionnel)", type: "text", placeholder: "@cabinet-adverse.fr" },
    ],
    summary: (c) => (c.account ? `Sur email : ${String(c.account)}` : "Non configuré"),
  },
  case_created: {
    kind: "trigger", fields: [
      { key: "sensitivity", label: "Sensibilité min.", type: "select", default: "any", options: [
        { value: "any", label: "Toutes" }, { value: "high", label: "Élevée seulement" } ] } ],
    summary: (c) => (c.sensitivity ? "À la création d'une affaire" : "Non configuré"),
  },
  piece_added: {
    kind: "trigger", fields: [
      { key: "file_type", label: "Type de pièce", type: "select", default: "any", options: [
        { value: "any", label: "Tous" }, { value: "pdf", label: "PDF" }, { value: "docx", label: "Word" } ] } ],
    summary: (c) => (c.file_type ? "À l'ajout d'une pièce" : "Non configuré"),
  },
  // Cœur
  agent: {
    kind: "agent",
    fields: [
      { key: "instruction", label: "Instruction", type: "textarea", placeholder: "Trouver les arrêts récents pertinents et rédiger une note…" },
      { key: "model", label: "Modèle local", type: "select", default: "praxia-local", options: [
        { value: "praxia-local", label: "Praxia local (défaut)" } ] },
    ],
    summary: (c) => (c.instruction ? `« ${String(c.instruction).slice(0, 40)}… »` : "Non configuré"),
  },
  // Outils
  legifrance: {
    kind: "tool", fields: [
      { key: "query", label: "Recherche", type: "text", placeholder: "responsabilité du fait des produits" },
      { key: "limit", label: "Nb de résultats", type: "number", default: 5 } ],
    summary: (c) => (c.query ? `Légifrance: « ${String(c.query).slice(0, 30)} »` : "Non configuré"),
  },
  cassation: {
    kind: "tool", fields: [
      { key: "chamber", label: "Chambre", type: "select", default: "all", options: [
        { value: "all", label: "Toutes" }, { value: "civ", label: "Civile" }, { value: "crim", label: "Criminelle" }, { value: "soc", label: "Sociale" } ] } ],
    summary: (c) => (c.chamber ? "Cour de cassation" : "Non configuré"),
  },
  web_search: {
    kind: "tool", fields: [{ key: "query", label: "Requête web", type: "text", placeholder: "actualité jurisprudentielle…" }],
    summary: (c) => (c.query ? `Web: « ${String(c.query).slice(0, 30)} »` : "Non configuré"),
  },
  precedents: {
    kind: "tool", fields: [{ key: "query", label: "Recherche précédents", type: "text", placeholder: "clause de non-concurrence" }],
    summary: (c) => (c.query ? `Précédents: « ${String(c.query).slice(0, 30)} »` : "Non configuré"),
  },
  // Logique
  condition: {
    kind: "logic", fields: [
      { key: "expression", label: "Condition (si)", type: "text", placeholder: "resultats.length > 0" },
      { key: "label_true", label: "Libellé branche vrai", type: "text", default: "Si trouvé" } ],
    summary: (c) => (c.expression ? `Si: ${String(c.expression).slice(0, 30)}` : "Non configuré"),
  },
  loop: {
    kind: "logic", fields: [
      { key: "over", label: "Itérer sur", type: "select", default: "active_cases", options: [
        { value: "active_cases", label: "Affaires actives" }, { value: "results", label: "Résultats précédents" } ] } ],
    summary: (c) => (c.over ? `Boucle sur ${String(c.over)}` : "Non configuré"),
  },
  // Sorties
  send_email: {
    kind: "output", fields: [
      { key: "to", label: "Destinataire", type: "text", placeholder: "helene@cabinet.fr" },
      { key: "subject", label: "Objet", type: "text", placeholder: "Note de veille hebdomadaire" } ],
    summary: (c) => (c.to ? `Email → ${String(c.to)}` : "Non configuré"),
  },
  create_document: {
    kind: "output", fields: [
      { key: "format", label: "Format", type: "select", default: "docx", options: [
        { value: "docx", label: "Word (.docx)" }, { value: "pdf", label: "PDF" } ] },
      { key: "title", label: "Titre du document", type: "text", placeholder: "Note de synthèse" } ],
    summary: (c) => (c.title ? `Document: ${String(c.title).slice(0, 30)}` : "Non configuré"),
  },
  notification: {
    kind: "output", fields: [
      { key: "message", label: "Message", type: "text", placeholder: "Nouvelle veille disponible" } ],
    summary: (c) => (c.message ? `Notif: « ${String(c.message).slice(0, 30)} »` : "Non configuré"),
  },
};

export function defaultConfig(_kind: string, type: string): Record<string, unknown> {
  const schema = NODE_CONFIG_SCHEMAS[type];
  if (!schema) return {};
  const out: Record<string, unknown> = {};
  for (const f of schema.fields) if (f.default !== undefined) out[f.key] = f.default;
  return out;
}

export function summarizeConfig(node: { kind: string; type: string; config?: Record<string, unknown> | undefined }): string {
  const schema = NODE_CONFIG_SCHEMAS[node.type];
  if (!schema) return "Non configuré";
  return schema.summary(node.config ?? {});
}
