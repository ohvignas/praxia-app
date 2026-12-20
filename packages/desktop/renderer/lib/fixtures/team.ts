import {
  Gavel,
  BookOpen,
  Mail,
  FileText,
  Folder,
  Database,
  ShieldCheck,
  Download,
  Sparkles,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type AgentTone = "blue" | "emerald" | "amber" | "rose" | "primary";
export type AgentStatus = "active" | "paused" | "draft";

export interface AgentToolFixture {
  icon: LucideIcon;
  label: string;
}

export interface AgentFixture {
  id: string;
  name: string;
  role: string;
  tone: AgentTone;
  description: string;
  tools: readonly AgentToolFixture[];
  schedule: string;
  runs: number;
  lastRun: string;
  success: number;
  status: AgentStatus;
}

export const AGENTS_FIXTURE: readonly AgentFixture[] = [
  {
    id: "sentinelle",
    name: "Sentinelle",
    role: "Veille jurisprudentielle",
    tone: "blue",
    description:
      "Surveille Cour de cassation, Conseil d'État et Légifrance pour repérer les arrêts pertinents pour vos affaires actives.",
    tools: [
      { icon: Gavel, label: "Cass." },
      { icon: BookOpen, label: "Légifrance" },
      { icon: Mail, label: "Email" },
    ],
    schedule: "Tous les vendredis · 07:00",
    runs: 47,
    lastRun: "il y a 2 j",
    success: 100,
    status: "active",
  },
  {
    id: "indexeur",
    name: "Classement des pièces",
    role: "Range automatiquement les pièces",
    tone: "emerald",
    description:
      "Lit les emails du RPVA et des cabinets adverses, extrait les PJ, les classe et range automatiquement les pièces dans la bonne affaire.",
    tools: [
      { icon: Mail, label: "RPVA" },
      { icon: FileText, label: "PDF reader" },
      { icon: Folder, label: "Affaires" },
    ],
    schedule: "À chaque email entrant",
    runs: 312,
    lastRun: "il y a 14 min",
    success: 98,
    status: "active",
  },
  {
    id: "redacteur",
    name: "Rédacteur",
    role: "Conclusions, mémoires & contrats",
    tone: "amber",
    description:
      "Rédige sur instruction des conclusions, mémoires, NDA et contrats à partir de vos précédents et de la jurisprudence.",
    tools: [
      { icon: FileText, label: "Word" },
      { icon: BookOpen, label: "Légifrance" },
      { icon: Database, label: "Précédents" },
    ],
    schedule: "Sur demande",
    runs: 28,
    lastRun: "hier · 17:42",
    success: 96,
    status: "active",
  },
  {
    id: "lucia",
    name: "Lucia",
    role: "Premier contact client",
    tone: "rose",
    description:
      "Répond automatiquement aux questions clients basiques par email. Escalade vers l'avocat si la demande est sensible.",
    tools: [
      { icon: Mail, label: "Outlook" },
      { icon: Database, label: "FAQ cabinet" },
    ],
    schedule: "Email entrant client",
    runs: 89,
    lastRun: "il y a 1 h",
    success: 92,
    status: "paused",
  },
  {
    id: "auditeur",
    name: "Auditeur",
    role: "Conformité Loi 25 / RGPD",
    tone: "primary",
    description:
      "Génère chaque mois le registre des traitements, vérifie les masquages PII et exporte l'audit pour le syndic.",
    tools: [
      { icon: ShieldCheck, label: "Audit" },
      { icon: Database, label: "Logs" },
      { icon: Download, label: "Export" },
    ],
    schedule: "1er du mois · 06:00",
    runs: 11,
    lastRun: "le 1er mai",
    success: 100,
    status: "active",
  },
  {
    id: "stratege",
    name: "Stratège",
    role: "Analyse d'affaire entrante",
    tone: "blue",
    description:
      "Sur création d'une nouvelle affaire, génère la synthèse, identifie les forces, faiblesses et risques procéduraux.",
    tools: [
      { icon: Folder, label: "Affaires" },
      { icon: BookOpen, label: "Jurisprudence" },
      { icon: Sparkles, label: "Praxia" },
    ],
    schedule: "Nouvelle affaire créée",
    runs: 6,
    lastRun: "il y a 4 j",
    success: 100,
    status: "draft",
  },
];
