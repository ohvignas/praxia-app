import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/common/Skeleton";

export function ClientsTableSkeleton() {
  return (
    <Card className="p-0 overflow-hidden">
      <div className="border-b border-border bg-muted/60 px-4 py-3">
        <Skeleton className="h-3 w-48" />
      </div>
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-border px-4 py-3 last:border-b-0">
          <Skeleton className="size-9 rounded-full" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-28 ml-auto" />
        </div>
      ))}
    </Card>
  );
}
