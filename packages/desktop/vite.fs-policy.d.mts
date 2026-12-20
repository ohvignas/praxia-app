// Types de vite.fs-policy.mjs (importé par vite.config.ts et par les tests du banc procès).
export declare const REFUS: string[];
export declare function fsDuRenderer(
  env: NodeJS.ProcessEnv,
  desktopDir: string,
): { strict: true; allow: string[]; deny: string[] } | undefined;
/** Plugin vite du chemin réel (vide sans PRAXIA_VITE_FS_STRICT=1). */
export declare function gardeFsReelle(env: NodeJS.ProcessEnv, desktopDir: string): import("vite").Plugin[];
