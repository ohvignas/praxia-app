// Types du contrôle des conflits d'intérêts.
import { z } from "zod";

export const ConflictHitSchema = z.object({
  kind: z.enum(["client", "partie_adverse", "avocat_adverse", "piece"]),
  label: z.string().max(500),
  caseId: z.string().max(120).nullable(),
  caseReference: z.string().max(120).nullable(),
  /** Client du cabinet trouvé (`kind: "client"`) : distingue deux clients homonymes. Absent des traces anciennes. */
  clientId: z.string().max(120).nullable().optional(),
});
export type ConflictHit = z.infer<typeof ConflictHitSchema>;

export const ConflictCheckQuery = z.object({
  name: z.string().trim().min(1).max(255),
  role: z.enum(["client", "adverse"]),
  /** Client existant choisi : ses propres affaires ne sont pas des conflits. */
  clientId: z.string().trim().min(1).max(120).optional(),
});

/** Nombre maximal de touches renvoyées (et mémorisées sur l'affaire). */
export const MAX_CONFLICT_HITS = 20;
