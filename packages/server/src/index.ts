// @praxia/server — handlers OpenAI-compat (Plan 27).
export const PACKAGE = "@praxia/server" as const;
export * as OpenAiApi from "./api/v1/openai/index.js";
export * as PraxiaApi from "./api/v1/praxia/index.js";
export * as Auth from "./auth/index.js";
