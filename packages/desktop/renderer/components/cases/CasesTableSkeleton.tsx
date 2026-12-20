import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/common/Skeleton";

export function CasesTableSkeleton() {
  return (
    <Card
      className="overflow-hidden p-0"
      aria-busy="true"
      aria-label="Chargement des affaires"
    >
      <div className="space-y-2 p-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-9 rounded-full" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="ml-auto h-4 w-24" />
          </div>
        ))}
      </div>
    </Card>
  );
}
