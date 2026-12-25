import Form from "next/form";
import { CalendarRange, MapPin, PackageOpen, Search } from "lucide-react";
import { CATEGORY_LABELS, DURATION_UNITS, STORAGE_CATEGORIES } from "@/modules/storage/constants";
import { cn } from "@/lib/utils";

const DURATION_NAMES = { daily: "A few days", weekly: "A few weeks", monthly: "Months" } as const;

const segment = "group/seg relative flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-4 py-3 transition-colors focus-within:bg-muted/70 hover:bg-muted/50 lg:rounded-full lg:px-6";
const label = "block text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-muted-foreground";
const control = "block w-full truncate bg-transparent text-[0.95rem] font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground/75";

/**
 * The homepage storage search: a plain GET form to /search, so it works without JavaScript.
 * One rounded bar on large screens, stacked fields on phones. Native selects keep the
 * phone's own picker, which is the fastest way to choose on a touch screen.
 */
export function HeroSearch({ locations, className }: { locations: { area: string; city: string }[]; className?: string }) {
  return (
    <Form
      action="/search"
      aria-label="Search for storage"
      className={cn(
        "relative flex flex-col gap-1 rounded-[1.75rem] border border-border/70 bg-card p-2 shadow-float lg:flex-row lg:items-center lg:gap-0 lg:rounded-full",
        className,
      )}
    >
      <label htmlFor="hero-location" className={cn(segment, "lg:flex-[1.5]")}>
        <MapPin className="size-5 shrink-0 text-emerald" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={label}>Where</span>
          <input id="hero-location" name="location" placeholder="Area, city or university" list="hero-locations" autoComplete="off" maxLength={100} className={control} />
        </span>
        <datalist id="hero-locations">
          {locations.map((l) => (
            <option key={`${l.area}-${l.city}`} value={l.area} label={`${l.area}, ${l.city}`} />
          ))}
        </datalist>
      </label>
      <Divider />
      <label htmlFor="hero-category" className={segment}>
        <PackageOpen className="size-5 shrink-0 text-emerald" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={label}>What</span>
          <select id="hero-category" name="category" defaultValue="" className={cn(control, "cursor-pointer appearance-none")}>
            <option value="">Anything</option>
            {STORAGE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </span>
      </label>
      <Divider />
      <label htmlFor="hero-duration" className={segment}>
        <CalendarRange className="size-5 shrink-0 text-emerald" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={label}>How long</span>
          <select id="hero-duration" name="duration" defaultValue="" className={cn(control, "cursor-pointer appearance-none")}>
            <option value="">Any duration</option>
            {DURATION_UNITS.map((d) => (
              <option key={d} value={d}>
                {DURATION_NAMES[d]}
              </option>
            ))}
          </select>
        </span>
      </label>
      <button
        type="submit"
        className="mt-1 inline-flex h-13 shrink-0 items-center justify-center gap-2 rounded-2xl bg-primary px-7 font-semibold text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.14)] transition-[background-color,transform] duration-200 hover:bg-primary-hover active:scale-[0.97] lg:mt-0 lg:h-14 lg:rounded-full"
      >
        <Search className="size-[1.1rem]" aria-hidden /> Find storage
      </button>
    </Form>
  );
}

function Divider() {
  return <span aria-hidden className="mx-4 h-px bg-border lg:mx-0 lg:h-8 lg:w-px" />;
}
