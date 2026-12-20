import { estimateMessagesTokens } from "./token-estimate.js";
import { computeBudget } from "./conversation-budget.js";

export type StepMsg = { role: string; content: unknown };

function flatten(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => {
        const t = (p as { text?: unknown }).text;
        return typeof t === "string" ? t : JSON.stringify(p);
      })
      .join(" ");
  }
  return content === undefined || content === null ? "" : JSON.stringify(content);
}

// Borne le contexte PENDANT un tour (boucle agent multi-etapes) : les resultats
// d'outils s'accumulent step apres step et peuvent depasser le num_ctx dans un
// SEUL tour. Renvoie une liste tronquee si on depasse le plafond dur, sinon null
// (aucun changement -> comportement inchange pour les tours normaux). Garde les
// messages systeme de tete (resume + rappel + persona) et les messages les plus
// recents qui tiennent ; garde toujours le tout dernier message.
export function trimMessagesToHardCap(
  messages: ReadonlyArray<StepMsg>,
  numCtx: number,
): StepMsg[] | null {
  if (messages.length === 0) return null;
  const flat = messages.map((m) => ({ role: String(m.role), content: flatten(m.content) }));
  const { hardCap } = computeBudget({ numCtx, systemTokens: 0, sourcesTokens: 0, summaryTokens: 0 });
  if (estimateMessagesTokens(flat) <= hardCap) return null;

  let lead = 0;
  while (lead < messages.length && String(messages[lead]!.role) === "system") lead++;

  const head = messages.slice(0, lead);
  let used = estimateMessagesTokens(flat.slice(0, lead));
  const tail: StepMsg[] = [];
  for (let i = messages.length - 1; i >= lead; i--) {
    const cost = estimateMessagesTokens([flat[i]!]);
    if (tail.length > 0 && used + cost > hardCap) break;
    tail.unshift(messages[i]!);
    used += cost;
  }
  return [...head, ...tail];
}
