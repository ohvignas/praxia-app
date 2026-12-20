import { cn } from "@/lib/cn";

/** Barres de niveau audio (réaction au micro en direct). */
export function VoiceWaveform({
  levels,
  className,
}: {
  levels: readonly number[];
  className?: string;
}) {
  return (
    <div
      className={cn("flex h-8 items-end justify-center gap-[3px]", className)}
      aria-hidden
    >
      {levels.map((level, i) => (
        <div
          key={i}
          className="w-[3px] rounded-full bg-primary transition-[height] duration-75 ease-out"
          style={{ height: `${Math.max(4, Math.round(level * 28))}px` }}
        />
      ))}
    </div>
  );
}
