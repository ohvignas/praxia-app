import { makeAssistantTool } from "@assistant-ui/react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { listCases } from "@/lib/api/cases";

/**
 * Actions frontend de l'agent : la navigation s'exécute DANS le navigateur
 * (assistant-ui lance `execute` côté client après que le modèle appelle l'outil).
 * Les factories sont isolées du composant pour rester testables sans router.
 *
 * Paramètres en JSON Schema brut (pas Zod) : assistant-ui sérialise le schéma
 * d'outil pour le transmettre au backend, et Zod v3 ne supporte pas cette
 * conversion (Zod v4 requis). Le JSON Schema, inliné, évite le conflit de version.
 */

/** Résout un id technique OU une référence humaine (ex: 2024/0171) vers l'id. */
export type ResolveCaseId = (idOrReference: string) => Promise<string | null>;

/**
 * Le prompt interdit au modèle d'AFFICHER l'id technique : il lui arrive donc
 * de passer la référence (2024/0171) aux outils → 404. Résolution défensive
 * référence→id avant de naviguer.
 */
export function buildOpenCaseExecute(navigate: (to: string) => void, resolveCaseId: ResolveCaseId) {
  return async ({ caseId }: { caseId: string }) => {
    const id = await resolveCaseId(caseId);
    // Jamais l'argument du modèle recopié : il deviendrait une « source » de citation.
    if (!id) return { error: "Dossier introuvable." };
    navigate(`/cases/${id}`);
    return { opened: id };
  };
}

export function buildOpenPiecesExecute(
  navigate: (to: string) => void,
  resolveCaseId: ResolveCaseId,
) {
  return async ({ caseId }: { caseId: string }) => {
    const id = await resolveCaseId(caseId);
    // Jamais l'argument du modèle recopié : il deviendrait une « source » de citation.
    if (!id) return { error: "Dossier introuvable." };
    navigate(`/cases/${id}/pieces`);
    return { opened: id };
  };
}

/** Résolution réelle : liste les dossiers (backend local) et matche id puis référence. */
async function resolveCaseIdFromApi(idOrReference: string): Promise<string | null> {
  const { data } = await listCases();
  return (
    data.find((c) => c.id === idOrReference)?.id ??
    data.find((c) => c.reference === idOrReference)?.id ??
    null
  );
}

export function FrontendTools() {
  const navigate = useNavigate();
  // `useNavigate` change d'identité à chaque navigation : on le lit via une ref
  // pour créer les composants-outils UNE seule fois par montage. Les recréer à
  // chaque render = nouveau type de composant React = démontage/remontage +
  // désenregistrement/réenregistrement des outils à chaque render.
  const navigateRef = useRef(navigate);
  useEffect(() => {
    navigateRef.current = navigate;
  });
  const [tools] = useState(() => {
    const nav = (to: string) => navigateRef.current(to);
    return {
      OpenCase: makeAssistantTool({
        toolName: "ouvrir_dossier",
        description:
          "Ouvre un dossier dans l'application (navigation). Passe l'id du dossier issu d'une recherche.",
        parameters: {
          type: "object",
          properties: {
            caseId: {
              type: "string",
              description: "Id technique du dossier (champ id de chercher_dossier)",
            },
          },
          required: ["caseId"],
          additionalProperties: false,
        },
        execute: buildOpenCaseExecute(nav, resolveCaseIdFromApi),
      }),
      OpenPieces: makeAssistantTool({
        toolName: "ouvrir_pieces",
        description: "Navigation de l'interface uniquement : ouvre l'onglet Pièces, ne lit aucun contenu.",
        parameters: {
          type: "object",
          properties: {
            caseId: {
              type: "string",
              description: "Id technique du dossier (champ id de chercher_dossier)",
            },
          },
          required: ["caseId"],
          additionalProperties: false,
        },
        execute: buildOpenPiecesExecute(nav, resolveCaseIdFromApi),
      }),
    };
  });
  return (
    <>
      <tools.OpenCase />
      <tools.OpenPieces />
    </>
  );
}
