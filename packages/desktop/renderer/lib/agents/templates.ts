// packages/desktop/renderer/lib/agents/templates.ts
import type { AgentGraph } from "./graph";

export interface AgentTemplate {
  id: string;
  name: string;
  description: string;
  tier: "standard" | "premium";
  graph: AgentGraph;
}

export const AGENT_TEMPLATES: AgentTemplate[] = [
  {
    id: "veille-hebdo",
    name: "Veille hebdomadaire",
    description: "Chaque vendredi, cherche la jurisprudence récente et t'envoie une note.",
    tier: "standard",
    graph: {
      nodes: [
        { id: "t", kind: "trigger", type: "cron", position: { x: 40, y: 180 }, data: { label: "Tous les vendredis 7h", config: { frequency: "weekly", day: "fri", time: "07:00" } } },
        { id: "tool", kind: "tool", type: "legifrance", position: { x: 320, y: 180 }, data: { label: "Légifrance", config: { query: "", limit: 5 } } },
        { id: "ag", kind: "agent", type: "agent", position: { x: 600, y: 180 }, data: { label: "Sentinelle", config: { instruction: "Résume les arrêts trouvés en une note claire pour l'avocat." } } },
        { id: "out", kind: "output", type: "notification", position: { x: 880, y: 180 }, data: { label: "Notification", config: { message: "Note de veille prête" } } },
      ],
      edges: [
        { id: "e1", source: "t", target: "tool" },
        { id: "e2", source: "tool", target: "ag" },
        { id: "e3", source: "ag", target: "out" },
      ],
    },
  },
  {
    id: "tri-emails",
    name: "Tri des emails entrants",
    description: "À chaque email reçu, l'agent le classe et te notifie si c'est urgent.",
    tier: "standard",
    graph: {
      nodes: [
        { id: "t", kind: "trigger", type: "email", position: { x: 40, y: 180 }, data: { label: "Email reçu", config: { account: "outlook" } } },
        { id: "ag", kind: "agent", type: "agent", position: { x: 320, y: 180 }, data: { label: "Trieur", config: { instruction: "Classe cet email (urgent / normal) et résume-le." } } },
        { id: "out", kind: "output", type: "notification", position: { x: 600, y: 180 }, data: { label: "Notification", config: { message: "Nouvel email classé" } } },
      ],
      edges: [
        { id: "e1", source: "t", target: "ag" },
        { id: "e2", source: "ag", target: "out" },
      ],
    },
  },
  {
    id: "premium-relance-pieces",
    name: "Relance pièces manquantes",
    description: "Chaque lundi, prépare une checklist de pièces à réclamer et affiche une notification.",
    tier: "premium",
    graph: {
      nodes: [
        { id: "t", kind: "trigger", type: "cron", position: { x: 40, y: 180 }, data: { label: "Chaque lundi 8h30", config: { frequency: "weekly", day: "mon", time: "08:30" } } },
        { id: "ag", kind: "agent", type: "agent", position: { x: 320, y: 180 }, data: { label: "Préparation relance", config: { instruction: "Repère les pièces probablement manquantes, formule une checklist courte et indique les points à vérifier avant toute relance. Ne promets aucun envoi automatique." } } },
        { id: "out", kind: "output", type: "notification", position: { x: 640, y: 180 }, data: { label: "Notification", config: { message: "Checklist de pièces à réclamer prête" } } },
      ],
      edges: [
        { id: "e1", source: "t", target: "ag" },
        { id: "e2", source: "ag", target: "out" },
      ],
    },
  },
  {
    id: "premium-synthese-mensuelle",
    name: "Synthèse mensuelle affaires sensibles",
    description: "Chaque début de mois, prépare une note interne des affaires à surveiller.",
    tier: "premium",
    graph: {
      nodes: [
        { id: "t", kind: "trigger", type: "cron", position: { x: 40, y: 180 }, data: { label: "Début de mois 9h", config: { frequency: "monthly", day: 1, time: "09:00" } } },
        { id: "ag", kind: "agent", type: "agent", position: { x: 320, y: 180 }, data: { label: "Synthèse sensible", config: { instruction: "Prépare une synthèse interne des dossiers sensibles : enjeux, prochaines échéances visibles, pièces à contrôler et questions ouvertes. Reste factuel et signale les incertitudes." } } },
        { id: "out", kind: "output", type: "notification", position: { x: 640, y: 180 }, data: { label: "Notification", config: { message: "Synthèse mensuelle prête" } } },
      ],
      edges: [
        { id: "e1", source: "t", target: "ag" },
        { id: "e2", source: "ag", target: "out" },
      ],
    },
  },
];
