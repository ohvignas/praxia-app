// Détecte les ressources matérielles du poste pour choisir un tier de modèle.
import si from "systeminformation";

import type { HardwareInfo } from "./types.js";

/**
 * Lecture asynchrone — RAM, CPU, GPU primaire, disque libre.
 * Throws si systeminformation ne répond pas (très rare).
 */
export async function detectHardware(): Promise<HardwareInfo> {
  const [mem, cpu, graphics, fs] = await Promise.all([
    si.mem(),
    si.cpu(),
    si.graphics(),
    si.fsSize(),
  ]);

  const ramGb = Math.round(mem.total / 1024 / 1024 / 1024);
  const primaryGpu = graphics.controllers[0];
  const rootFs = fs.find((f) => f.mount === "/" || f.mount === "C:");
  const diskFreeGb = rootFs ? Math.floor(rootFs.available / 1024 / 1024 / 1024) : 0;

  const result: HardwareInfo = {
    ramGb,
    cpuArch: cpu.manufacturer + " " + cpu.brand,
    diskFreeGb,
  };
  if (primaryGpu) {
    result.gpu = {
      vendor: primaryGpu.vendor ?? "unknown",
      model: primaryGpu.model ?? "unknown",
      vramGb: typeof primaryGpu.memoryTotal === "number"
        ? Math.round(primaryGpu.memoryTotal / 1024)
        : undefined,
    };
  }
  return result;
}
