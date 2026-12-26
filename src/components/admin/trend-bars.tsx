import type { TrendPoint } from "@/modules/admin/stats";

const DAY = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", timeZone: "UTC" });
const label = (day: string) => DAY.format(new Date(`${day}T00:00:00Z`));

/**
 * One series of daily bars, drawn with plain HTML so it renders on the
 * server. Each day shows its exact value on hover or focus, and a hidden
 * table carries the same numbers for screen readers.
 */
export function TrendBars({ title, total, points, format, empty }: { title: string; total: string; points: TrendPoint[]; format: (v: number) => string; empty: string }) {
  const max = Math.max(0, ...points.map((p) => p.value));
  const hasData = max > 0;
  return (
    <figure className="min-w-0">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-muted-foreground">{title}</span>
        <span className="tnum font-display text-xl font-bold tracking-tight">{total}</span>
      </figcaption>
      <div className="relative mt-4" aria-hidden>
        {hasData && <span className="tnum absolute -top-1 left-0 -translate-y-full text-[0.68rem] text-muted-foreground">{format(max)}</span>}
        <div className="flex h-32 items-end gap-0.5 border-b border-border pt-1">
          {points.map((p) => {
            const pct = hasData ? (p.value / max) * 100 : 0;
            return (
              <div key={p.day} className="group relative flex h-full min-w-0 flex-1 items-end">
                <div className="w-full rounded-t-[4px] bg-emerald/85 transition-colors group-hover:bg-primary" style={{ height: p.value ? `max(${pct}%, 3px)` : 0 }} />
                <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-forest px-2 py-1 text-[0.7rem] text-white shadow-float group-hover:block">
                  {label(p.day)} · <span className="tnum font-semibold">{format(p.value)}</span>
                </span>
              </div>
            );
          })}
        </div>
        <div className="mt-1.5 flex justify-between text-[0.68rem] text-muted-foreground">
          <span>{points[0] && label(points[0].day)}</span>
          <span>Today</span>
        </div>
        {!hasData && <p className="absolute inset-x-0 top-12 text-center text-sm text-muted-foreground">{empty}</p>}
      </div>
      <table className="sr-only">
        <caption>{title}, by day</caption>
        <tbody>
          {points.map((p) => (
            <tr key={p.day}>
              <th scope="row">{label(p.day)}</th>
              <td>{format(p.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
