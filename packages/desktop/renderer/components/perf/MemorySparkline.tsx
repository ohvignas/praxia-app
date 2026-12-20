import type { HealthLevel } from "@/praxia-bridge";

const W = 100;
const H = 32;

// Couleur de la courbe par niveau (même code couleur que la pastille). `currentColor`
// → stroke + fill héritent de la classe text-*.
const STROKE: Record<HealthLevel, string> = {
  optimal: "text-emerald-500",
  tendu: "text-amber-500",
  bride: "text-red-500",
};

/**
 * Courbe d'aire de l'occupation RAM (ratio 0..1) en temps réel. Échelle absolue
 * 0–100 % (honnête : on ne « zoome » pas sur le bruit). SVG pur, sans dépendance.
 */
export function MemorySparkline({ samples, level }: { samples: number[]; level: HealthLevel }) {
  const pts = samples.map((r, i) => {
    const x = samples.length === 1 ? W : (i / (samples.length - 1)) * W;
    const y = H - Math.max(0, Math.min(1, r)) * H;
    return { x, y };
  });

  const line = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const first = pts[0];
  const last = pts[pts.length - 1];
  const area =
    first && last
      ? `M ${first.x.toFixed(1)},${H} L ${line.replace(/ /g, " L ")} L ${last.x.toFixed(1)},${H} Z`
      : "";

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className={`h-12 w-full ${STROKE[level]}`}
      role="img"
      aria-label="Courbe d'utilisation de la mémoire en temps réel"
    >
      {/* repères 50 % et 100 % (discrets) */}
      <line x1="0" y1={H / 2} x2={W} y2={H / 2} className="stroke-zinc-200 dark:stroke-zinc-700" strokeWidth="0.5" />
      {pts.length >= 2 && (
        <>
          <path d={area} fill="currentColor" opacity="0.12" />
          <polyline
            points={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </>
      )}
    </svg>
  );
}
