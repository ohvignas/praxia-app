const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { flipFuses, FuseVersion, FuseV1Options } = require("@electron/fuses");

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "darwin") return;

  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);
  const electronBinary = path.join(appPath, "Contents", "MacOS", context.packager.appInfo.productFilename);

  // Durcissement par fuses @electron/fuses (intégrité du binaire au runtime).
  // RunAsNode reste ON : le backend est spawné via ELECTRON_RUN_AS_NODE (cf. main.ts).
  //
  // OnlyLoadAppFromAsar + EnableEmbeddedAsarIntegrityValidation : désormais ACTIVÉS
  // (un Apple Developer ID existe → la tâche signature/notarisation est faite). Le
  // hash d'intégrité de app.asar est injecté par electron-builder dans Info.plist
  // (ElectronAsarIntegrity) → la validation runtime trouve les données attendues et
  // l'app démarre. OnlyLoadAppFromAsar interdit le chargement depuis un dossier app/
  // déballé (anti-tampering). EnableCookieEncryption chiffre le cookie store via l'OS.
  //
  // Le flip mute le binaire → il DOIT précéder toute signature. La signature ad-hoc
  // ci-dessous couvre le build local non signé ; pour un build Developer ID,
  // electron-builder re-signe l'app (hardened runtime + entitlements) APRÈS ce hook.
  await flipFuses(electronBinary, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: true,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.EnableCookieEncryption]: true,
  });

  // Signature ad-hoc APRÈS le flip (sinon la signature est invalidée). Pour un build
  // Developer ID, electron-builder re-signe par-dessus avec l'identité réelle.
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], {
    stdio: "inherit",
  });

  // T12 : le backend empaqueté doit charger onnxruntime-node, sharp et @huggingface/transformers (GLiNER, pseudonymisation
  // stricte). Sans lui, le mode en ligne et la recherche juridique refusent tout envoi :
  // on fait échouer le build plutôt que livrer une app qui ne peut rien envoyer.
  const resources = path.join(appPath, "Contents", "Resources");
  const out = execFileSync(
    electronBinary,
    [path.join(__dirname, "onnx-runtime-probe.cjs"), path.join(resources, "app.asar", "dist-electron", "backend-bundle.cjs")],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8" },
  );
  const unpackedDir = path.join(resources, "app.asar.unpacked", "node_modules");
  const unpacked = ["onnxruntime-node/bin", "sharp", "@img"].map((p) => path.join(unpackedDir, p));
  if (!out.includes("ONNX_RUNTIME_OK") || !unpacked.every((p) => require("node:fs").existsSync(p))) {
    throw new Error(`[after-pack] onnxruntime-node non chargeable par le backend empaqueté : ${out.trim()}`);
  }
  process.stdout.write(`[after-pack] ${out.trim()}\n`);
};
