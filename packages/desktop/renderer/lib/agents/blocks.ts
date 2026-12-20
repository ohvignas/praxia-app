// packages/desktop/renderer/lib/agents/blocks.ts
import { Clock, Mail, Folder, Upload, Book, Gavel, Globe, Database, GitBranch, Workflow, Send, FileText, Bell, Bot } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { AgentNodeKind } from "./graph";

export interface BlockDef { kind: AgentNodeKind; type: string; name: string; subtitle: string; icon: LucideIcon; comingSoon?: boolean }
export interface BlockGroupDef { label: string; blocks: BlockDef[] }

export const AGENT_BLOCK: BlockDef = { kind: "agent", type: "agent", name: "Agent", subtitle: "LLM local + instruction", icon: Bot };

export const BLOCK_GROUPS: BlockGroupDef[] = [
  { label: "Déclencheurs", blocks: [
    { kind: "trigger", type: "cron", name: "Planification", subtitle: "Cron · récurrent", icon: Clock },
    { kind: "trigger", type: "email", name: "Email reçu", subtitle: "Outlook · RPVA", icon: Mail },
    { kind: "trigger", type: "case_created", name: "Nouvelle affaire", subtitle: "Création d'affaire", icon: Folder },
    { kind: "trigger", type: "piece_added", name: "Pièce ajoutée", subtitle: "Classement des pièces", icon: Upload },
  ]},
  { label: "Outils", blocks: [
    { kind: "tool", type: "legifrance", name: "Légifrance", subtitle: "Recherche article", icon: Book },
    { kind: "tool", type: "cassation", name: "Cour de cassation", subtitle: "Veille décisions", icon: Gavel, comingSoon: true },
    { kind: "tool", type: "web_search", name: "Recherche web", subtitle: "Veille externe", icon: Globe, comingSoon: true },
    { kind: "tool", type: "precedents", name: "Précédents cabinet", subtitle: "Base locale", icon: Database, comingSoon: true },
  ]},
  { label: "Logique", blocks: [
    { kind: "logic", type: "condition", name: "Condition", subtitle: "Si / sinon", icon: GitBranch },
    { kind: "logic", type: "loop", name: "Boucle", subtitle: "Pour chaque affaire", icon: Workflow },
  ]},
  { label: "Sorties", blocks: [
    { kind: "output", type: "send_email", name: "Envoyer email", subtitle: "Compte Outlook", icon: Send, comingSoon: true },
    { kind: "output", type: "create_document", name: "Créer document", subtitle: ".docx / .pdf", icon: FileText, comingSoon: true },
    { kind: "output", type: "notification", name: "Notification", subtitle: "App Praxia", icon: Bell },
  ]},
];

export function findBlock(kind: string, type: string): BlockDef | undefined {
  if (kind === "agent") return AGENT_BLOCK;
  for (const g of BLOCK_GROUPS) {
    const b = g.blocks.find((x) => x.kind === kind && x.type === type);
    if (b) return b;
  }
  return undefined;
}
