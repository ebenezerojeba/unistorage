import Link from "next/link";
import { cn } from "@/lib/utils";

/** Server-rendered tab links that set a query param (works without JS). */
export function FilterTabs({ basePath, param = "status", current, options }: { basePath: string; param?: string; current?: string; options: { value?: string; label: string; count?: number }[] }) {
  return (
    <nav aria-label="Filter" className="mb-4 flex gap-1 overflow-x-auto border-b">
      {options.map((o) => {
        const active = (o.value ?? "") === (current ?? "");
        const href = o.value ? `${basePath}?${param}=${o.value}` : basePath;
        return (
          <Link
            key={o.label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm", active ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {o.label}
            {o.count != null && <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs">{o.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

export function Pagination({ basePath, page, pageSize, total, params = {} }: { basePath: string; page: number; pageSize: number; total: number; params?: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(Object.entries({ ...params, page: String(p) }).filter(([, v]) => v) as [string, string][]);
    return `${basePath}?${q}`;
  };
  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
      <span className="text-muted-foreground">
        Page {page} of {pages} · {total} total
      </span>
      <div className="flex gap-2">
        {page > 1 && (
          <Link className="rounded-md border px-3 py-1.5 hover:bg-muted" href={href(page - 1)}>
            Previous
          </Link>
        )}
        {page < pages && (
          <Link className="rounded-md border px-3 py-1.5 hover:bg-muted" href={href(page + 1)}>
            Next
          </Link>
        )}
      </div>
    </nav>
  );
}
