import { makeAssistantToolUI } from "@assistant-ui/react";
import { StoppedActionNotice, stoppedActionNotice } from "./stopped-action";

type Args = { to?: string[]; subject?: string };

/**
 * `envoyer_email` n'a pas d'autre carte : seule la carte d'arrêt est rendue (envoi validé puis « Arrêter »), avec
 * le même texte que les autres écritures. Hors de ce cas, rien n'est affiché, comme avant.
 */
export const SendEmailToolUI = makeAssistantToolUI<Args, unknown>({
  toolName: "envoyer_email",
  render: ({ args, result, status, approval, toolCallId }) =>
    stoppedActionNotice({ approval, result, status }) ? (
      <StoppedActionNotice title={`Envoi de l'e-mail ${args?.subject ?? ""}`.trim()} toolCallId={toolCallId} />
    ) : null,
});
