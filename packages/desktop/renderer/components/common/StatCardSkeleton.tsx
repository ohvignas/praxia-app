import { Skeleton } from "@/components/common/Skeleton";

export function StatCardSkeleton() {
  return (
    <div
      className="flex items-center gap-4 rounded-xl border border-border bg-card p-4"
      aria-busy="true"
    >
      <Skeleton className="size-11 rounded-xl" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-6 w-16" />
        <Skeleton className="h-3 w-24" />
      </div>
    </div>
  );
}
