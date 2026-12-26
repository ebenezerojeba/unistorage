import { Skeleton } from "@/components/ui/feedback";

/** Shown while a new search renders on the server: the same shapes as the results. */
export default function SearchLoading() {
  return (
    <div className="container-page pb-24 pt-6 lg:pt-10" aria-busy="true" aria-label="Loading storage">
      <Skeleton className="h-3 w-36" />
      <Skeleton className="mt-3 h-10 w-72 max-w-full" />
      <Skeleton className="mt-3 h-4 w-56" />
      <div className="mt-6 flex gap-2 overflow-hidden">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-32 shrink-0 rounded-full" />
        ))}
      </div>
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <div className="grid gap-5 sm:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="overflow-hidden rounded-3xl border border-border/80 bg-card p-2 shadow-soft">
              <Skeleton className="aspect-[4/3] rounded-[1.15rem]" />
              <div className="space-y-3 p-3">
                <Skeleton className="h-5 w-4/5" />
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-4 w-2/5" />
              </div>
            </div>
          ))}
        </div>
        <Skeleton className="hidden h-[calc(100dvh-7.5rem)] rounded-3xl lg:block" />
      </div>
    </div>
  );
}
