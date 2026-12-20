import type { CapabilityFlags } from "./capabilities-store";

/**
 * Une compétence = un preset nommé qui combine des instructions système et un
 * ensemble de capacités à activer. Sélectionnable dans le menu « + ». On se
 * branche sur les mécanismes existants (instructions réactives + capabilities),
 * pas un nouveau moteur.
 */
export interface Competence {
  id: string;
  label: string;
  description: string;
  instructions: string;
  capabilities: Partial<CapabilityFlags>;
}

export const COMPETENCES: readonly Competence[] = [
  {
    id: "redaction",
    label: "Rédaction d'actes",
    description: "Rédige actes et courriers juridiques",
    instructions:
      "Compétence active : RÉDACTION D'ACTES. Rédige des actes juridiques : structure formelle, formules consacrées, ton soutenu, mentions obligatoires.",
    capabilities: {},
  },
  {
    id: "veille",
    label: "Veille juridique",
    description: "Cherche jurisprudence et actualité sur le web",
    instructions:
      "Compétence active : VEILLE JURIDIQUE. Privilégie les sources récentes et cite systématiquement les références (URL, arrêts).",
    capabilities: { webSearch: true },
  },
  {
    id: "analyse",
    label: "Analyse de pièces",
    description: "Analyse en profondeur le dossier",
    instructions:
      "Compétence active : ANALYSE DE PIÈCES. Analyse en profondeur les pièces du dossier, avec sources et raisonnement étayé.",
    capabilities: { deepResearch: true },
  },
];

export function competenceById(id: string | null): Competence | null {
  return id ? (COMPETENCES.find((c) => c.id === id) ?? null) : null;
}

export function competenceInstruction(id: string | null): string {
  return competenceById(id)?.instructions ?? "";
}
