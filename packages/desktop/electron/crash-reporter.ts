// Crash reporting SOUVERAIN : capture locale uniquement, AUCUN upload réseau
// (les dumps peuvent contenir mémoire/données client). cf. skills/electron-desktop §3.
// `submitURL` est requis par l'API Electron mais inutilisé (uploadToServer=false).

export interface LocalCrashReporterOptions {
  productName: string;
  companyName: string;
  submitURL: string;
  uploadToServer: boolean;
  compress: boolean;
  ignoreSystemCrashHandler: boolean;
}

export function localCrashReporterOptions(): LocalCrashReporterOptions {
  return {
    productName: "Praxia",
    companyName: "Illith",
    submitURL: "",
    uploadToServer: false,
    compress: true,
    ignoreSystemCrashHandler: false,
  };
}

// Démarre le crashReporter. Lazy-require d'`electron` pour rester importable en
// test (vitest/node, où `electron` n'existe pas). À appeler AVANT app ready.
export function startLocalCrashReporter(): void {
  const { crashReporter } = require("electron") as typeof import("electron");
  crashReporter.start(localCrashReporterOptions());
}
