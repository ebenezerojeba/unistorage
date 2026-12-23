import Form from "next/form";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Label, Select } from "@/components/ui/input";
import { koboToNairaString } from "@/lib/money";
import type { SearchFilters as Filters } from "@/modules/storage/search";
import { CATEGORY_LABELS, NIGERIAN_STATES, STORAGE_CATEGORIES } from "@/modules/storage/constants";

const UNIT_LABEL = { daily: "per day", weekly: "per week", monthly: "per month" } as const;

/** Every filter from the spec, as a plain GET form (works without JavaScript). */
export function SearchFilters({ filters, today, locations, idPrefix: p }: { filters: Filters; today: string; locations: { area: string; city: string }[]; idPrefix: string }) {
  const priceUnit = filters.duration ?? "monthly";
  return (
    <Form action="/search" className="space-y-5" aria-label="Filter storage">
      <input type="hidden" name="sort" value={filters.sort} />
      <FilterField id={`${p}-location`} label="Location">
        <Input id={`${p}-location`} name="location" defaultValue={filters.location} placeholder="Area, city or university" list={`${p}-locations`} autoComplete="off" maxLength={100} />
        <datalist id={`${p}-locations`}>
          {locations.map((l) => (
            <option key={`${l.area}-${l.city}`} value={l.area} label={`${l.area}, ${l.city}`} />
          ))}
        </datalist>
      </FilterField>
      <FilterField id={`${p}-state`} label="State">
        <Select id={`${p}-state`} name="state" defaultValue={filters.state ?? ""}>
          <option value="">All states</option>
          {NIGERIAN_STATES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </Select>
      </FilterField>
      <FilterField id={`${p}-q`} label="Keyword">
        <Input id={`${p}-q`} name="q" defaultValue={filters.q} placeholder="e.g. climate controlled" maxLength={100} />
      </FilterField>
      <FilterField id={`${p}-category`} label="What you're storing">
        <Select id={`${p}-category`} name="category" defaultValue={filters.category ?? ""}>
          <option value="">Any category</option>
          {STORAGE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </Select>
      </FilterField>

      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-sm font-medium">Pricing model</legend>
        <Radio name="model" value="" label="Compare both" checked={!filters.model} />
        <Radio name="model" value="item" label="Item-based (pay per item)" checked={filters.model === "item"} />
        <Radio name="model" value="space" label="Space-based (rent an area)" checked={filters.model === "space"} />
      </fieldset>
      <FilterField id={`${p}-space`} label="Space type" hint="Applies to space-based storage">
        <Select id={`${p}-space`} name="space" defaultValue={filters.space ?? ""}>
          <option value="">Shared or private</option>
          <option value="shared">Shared space</option>
          <option value="private">Private space</option>
        </Select>
      </FilterField>

      <FilterField id={`${p}-duration`} label="Pricing period">
        <Select id={`${p}-duration`} name="duration" defaultValue={filters.duration ?? ""}>
          <option value="">Any (daily, weekly or monthly)</option>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </Select>
      </FilterField>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Price range (₦ {UNIT_LABEL[priceUnit]})</legend>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor={`${p}-min`} className="sr-only">Minimum price</Label>
            <Input id={`${p}-min`} name="minPrice" inputMode="numeric" placeholder="Min" defaultValue={filters.minPriceKobo != null ? koboToNairaString(filters.minPriceKobo) : ""} maxLength={12} />
          </div>
          <div>
            <Label htmlFor={`${p}-max`} className="sr-only">Maximum price</Label>
            <Input id={`${p}-max`} name="maxPrice" inputMode="numeric" placeholder="Max" defaultValue={filters.maxPriceKobo != null ? koboToNairaString(filters.maxPriceKobo) : ""} maxLength={12} />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-1.5 text-sm font-medium">Available capacity</legend>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor={`${p}-units`} className="text-xs font-normal text-muted-foreground">Units needed</Label>
            <Input id={`${p}-units`} name="units" type="number" min={1} max={1000} defaultValue={filters.units > 1 ? filters.units : ""} placeholder="1" />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${p}-from`} className="text-xs font-normal text-muted-foreground">From</Label>
            <Input id={`${p}-from`} name="from" type="date" min={today} defaultValue={filters.from === today ? "" : filters.from} />
          </div>
        </div>
      </fieldset>

      <FilterField id={`${p}-ptype`} label="Provider type">
        <Select id={`${p}-ptype`} name="providerType" defaultValue={filters.providerType ?? ""}>
          <option value="">Individuals and businesses</option>
          <option value="individual">Individual providers</option>
          <option value="business">Registered businesses</option>
        </Select>
      </FilterField>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox name="pickup" value="1" defaultChecked={!!filters.pickup} /> Pickup available
      </label>

      <div className="flex gap-2 pt-1">
        <Button type="submit" className="flex-1">
          Apply filters
        </Button>
        <Button asChild variant="outline">
          <Link href="/search">Clear</Link>
        </Button>
      </div>
    </Form>
  );
}

function FilterField({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Radio({ name, value, label, checked }: { name: string; value: string; label: string; checked: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="radio" name={name} value={value} defaultChecked={checked} className="size-4 accent-primary" /> {label}
    </label>
  );
}
