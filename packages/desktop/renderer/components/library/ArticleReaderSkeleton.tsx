import { Skeleton } from "@/components/common/Skeleton";

export function ArticleReaderSkeleton() {
  return (
    <div className="max-w-[680px] mx-auto px-10 pt-12 pb-16 space-y-6" aria-busy="true">
      <Skeleton className="h-3 w-40" />
      <Skeleton className="h-9 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
      <div className="space-y-3 pt-6">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-10/12" />
        <Skeleton className="h-4 w-9/12" />
      </div>
    </div>
  );
}
