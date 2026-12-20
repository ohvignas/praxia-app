import { apiFetch } from "./client";

// Mirrors packages/server/src/api/v1/praxia/types.ts → ScoreResponse.
export interface ScoreDto {
  score: number;
  computed_at: string;
  period: "day" | "week" | "month";
  breakdown: Record<string, number>;
}

export async function getScore(): Promise<ScoreDto> {
  return apiFetch<ScoreDto>("/v1/score");
}
