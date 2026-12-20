// Types du module JS de `dev:full` (dev-local-env.mjs), pour ses tests.
export function childEnvFor(
  fileEnv: Record<string, string>,
  processEnv: Record<string, string | undefined>,
): Record<string, string | undefined>;
export function seedValue(
  existing: Record<string, string | undefined>,
  processEnv: Record<string, string | undefined>,
  key: string,
  fallback: string,
): string;
export function persistedEnv(
  env: Record<string, string>,
  existing: Record<string, string | undefined>,
  processEnv: Record<string, string | undefined>,
): Record<string, string>;
export function importGrantToken(
  existing: Record<string, string | undefined>,
  bridge: string,
  generate: () => string,
): string;
export function realDataDirRefusal(dataDir: string, home: string): string | null;
