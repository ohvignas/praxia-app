import { formatCtxK } from "@/lib/context-length-stops";

/** « 8k contexte » à partir du num_ctx ; vide si inconnu (ancien build). Base 1024, comme la jauge. */
export function formatContextLabel(contextLength: number | undefined): string {
  if (!contextLength || contextLength <= 0) return "";
  return `${formatCtxK(contextLength)} contexte`;
}
