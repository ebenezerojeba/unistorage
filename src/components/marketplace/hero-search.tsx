import Form from "next/form";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { CATEGORY_LABELS, DURATION_UNITS, STORAGE_CATEGORIES } from "@/modules/storage/constants";

const DURATION_NAMES = { daily: "Days", weekly: "Weeks", monthly: "Months" } as const;

/** The homepage storage search: a plain GET form to /search, so it works without JavaScript. */
export function HeroSearch({ locations }: { locations: { area: string; city: string }[] }) {
  return (
    <Form action="/search" className="grid gap-3 rounded-xl border bg-card p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-[2fr_1.4fr_1fr_auto] lg:items-end" aria-label="Search for storage">
      <div className="space-y-1.5">
        <Label htmlFor="hero-location">Where?</Label>
        <Input id="hero-location" name="location" placeholder="Area, city or university, e.g. Yaba" list="hero-locations" autoComplete="off" maxLength={100} />
        <datalist id="hero-locations">
          {locations.map((l) => (
            <option key={`${l.area}-${l.city}`} value={l.area} label={`${l.area}, ${l.city}`} />
          ))}
        </datalist>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="hero-category">What are you storing?</Label>
        <Select id="hero-category" name="category" defaultValue="">
          <option value="">Anything</option>
          {STORAGE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="hero-duration">For how long?</Label>
        <Select id="hero-duration" name="duration" defaultValue="">
          <option value="">Any duration</option>
          {DURATION_UNITS.map((d) => (
            <option key={d} value={d}>
              {DURATION_NAMES[d]}
            </option>
          ))}
        </Select>
      </div>
      <Button type="submit" className="sm:col-span-2 lg:col-span-1">
        <Search className="size-4" aria-hidden /> Find Storage
      </Button>
    </Form>
  );
}
