import { Skeleton } from "@/components/common/Skeleton";

export function TocRailSkeleton() {
  return (
    <div className="space-y-1.5 p-2" aria-busy="true">
      {Array.from({ length: 12 }).map((_, i) => (
        <Skeleton key={i} className={`h-6 ${i % 3 === 0 ? "w-3/4" : i % 3 === 1 ? "w-2/3" : "w-1/2"}`} />
      ))}
    </div>
  );
}
