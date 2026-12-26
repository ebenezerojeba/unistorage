import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import {
  ArrowRight, ArrowUpRight, BadgeCheck, Boxes, Building2, Camera, CalendarRange, Check, ClipboardCheck, CreditCard, FileText, GraduationCap, House,
  KeyRound, Lock, Luggage, Package, PackageCheck, Scale, Search, ShieldCheck, Sofa, Truck, Tv, Warehouse, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeroSearch } from "@/components/marketplace/hero-search";
import { ListingCard, ListingPlaceholder } from "@/components/marketplace/listing-card";
import { LandingMotion } from "@/components/landing/landing-motion";
import { formatNaira, splitCommission } from "@/lib/money";
import { formatPercentBps } from "@/lib/utils";
import { getSettings } from "@/modules/admin/settings";
import { featuredListings, liveLocations, type SearchResult } from "@/modules/storage/search";
import { CATEGORY_LABELS, type StorageCategory } from "@/modules/storage/constants";
import storageUnits from "@/assets/photos/storage-units.jpg";
import packingAtHome from "@/assets/photos/packing-at-home.jpg";
import businessPacking from "@/assets/photos/business-packing.jpg";
import truckLoading from "@/assets/photos/truck-loading.jpg";
import labelledBins from "@/assets/photos/labelled-bins.jpg";
import warehouseAisle from "@/assets/photos/warehouse-aisle.jpg";

const CATEGORY_ICONS: Record<StorageCategory, LucideIcon> = {
  bags_suitcases: Luggage,
  boxes_cartons: Package,
  furniture: Sofa,
  household: House,
  electronics: Tv,
  documents: FileText,
  student_belongings: GraduationCap,
  mixed: Boxes,
};

const STEPS: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Search, title: "Find verified storage", body: "Search by area, university or city. Every provider is identity-checked and every listing reviewed before it goes live." },
  { icon: CreditCard, title: "Book and pay securely", body: "Choose days, weeks or months. See the full price up front and pay through Paystack, in full or monthly on longer stays." },
  { icon: Truck, title: "Drop off or get a pickup", body: "Bring your belongings yourself, or have them collected from your address where the listing offers pickup." },
  { icon: KeyRound, title: "Collect with a one-time code", body: "Every item is checked in with photos. Collect with a single-use code only you receive, or have it delivered back." },
];

const TRUST: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: BadgeCheck, title: "Verified providers", body: "Government ID and proof of address, plus CAC registration for businesses. Our team reviews every application." },
  { icon: Camera, title: "Itemised check-in", body: "Each item gets its own record with photos, condition notes and who received it." },
  { icon: KeyRound, title: "Protected collection", body: "Belongings are only released with your one-time code or QR code. Codes expire and can't be reused." },
  { icon: Lock, title: "Your data, protected", body: "Paystack handles payments, so we never see your card number. Personal data follows the Nigeria Data Protection Act." },
  { icon: ClipboardCheck, title: "A record of everything", body: "Bookings, payments, check-ins and releases are all logged, so any issue can be traced." },
  { icon: ShieldCheck, title: "Help when you need it", body: "If something goes wrong, open a dispute from your dashboard and our team will investigate." },
];

const FAQ: [string, string][] = [
  ["How do I know a storage provider is trustworthy?", "Every provider is verified by our team before they can publish a listing: we check government-issued ID, proof of address and, for businesses, CAC registration. Listings are reviewed separately, and providers are rated by customers after each booking."],
  ["What's the difference between item-based and space-based storage?", "Item-based storage charges per item type, for example per suitcase or per carton, up to a maximum size. Space-based storage rents you an area or volume, either shared with others or private to you. Search lets you filter and compare both."],
  ["How is the price calculated?", "The price is the unit price for your chosen duration (daily, weekly or monthly) multiplied by the number of units and the length of your booking. Pickup and return delivery are shown as separate transport charges. The price is calculated on our servers and saved with your booking, so it can't change afterwards."],
  ["Can I pay monthly?", "Yes. For bookings of two months or more you can pay month by month. Your first payment covers the first month and any transport, and later months are charged automatically to the card you authorised."],
  ["Do I have to take my belongings to the provider?", "No. Where a listing shows pickup, you can ask us to collect your belongings from your address on a preferred date. You can also request return delivery at the end of your booking."],
  ["How do I collect my belongings?", "Request a collection from your dashboard. Once the provider approves it you receive a one-time code (and QR code). The provider must verify that code before releasing anything, and the code expires after use."],
  ["What happens if an item is damaged or missing?", "Each item is photographed and recorded at check-in. If something is damaged or missing, open a dispute from your booking and our team will review the records with you and the provider."],
  ["How do I become a storage provider?", "Create a provider account, complete your profile, upload your verification documents and add bank details for payouts. Once approved, you can list your space and start receiving bookings."],
];

export default async function HomePage() {
  await connection(); // live data from the database: render per request
  const [featured, locations, settings] = await Promise.all([featuredListings(6), liveLocations(), getSettings()]);
  const example = splitCommission(1_000_000, settings.commissionBps);

  return (
    <>
      <LandingMotion />

      {/* ───────────────── Hero ───────────────── */}
      <section className="relative -mt-16 overflow-hidden pt-16 md:-mt-[4.5rem] md:pt-[4.5rem]">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(80%_60%_at_85%_0%,#e4eee7_0%,transparent_60%),radial-gradient(60%_50%_at_0%_100%,#f2ece1_0%,transparent_70%)]" />
        <div className="container-page grid items-center gap-12 pb-10 pt-8 lg:grid-cols-[1.02fr_1fr] lg:gap-16 lg:pb-16 lg:pt-14">
          <div>
            <p className="animate-fade-up inline-flex items-center gap-2 rounded-full border border-border bg-card/80 py-1 pl-1.5 pr-3.5 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur">
              <span className="grid size-6 place-items-center rounded-full bg-secondary text-primary">
                <ShieldCheck className="size-3.5" aria-hidden />
              </span>
              Verified storage, booked in minutes
            </p>
            <h1 className="text-display mt-6 text-[clamp(2.7rem,6.4vw,5.1rem)] text-foreground">
              <span className="animate-fade-up block [animation-delay:80ms]">Safe storage,</span>
              <span className="animate-fade-up block text-primary [animation-delay:160ms]">a short trip</span>
              <span className="animate-fade-up block [animation-delay:240ms]">from home.</span>
            </h1>
            <p className="animate-fade-up mt-6 max-w-[34rem] text-lg leading-relaxed text-muted-foreground [animation-delay:320ms]">
              Book verified storage near you for a weekend, a semester or a whole relocation. See real availability, pay securely, and have your things picked up
              where it&apos;s offered.
            </p>
            <ul className="animate-fade-up mt-7 flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium [animation-delay:400ms]">
              {["ID-verified providers", "Paystack-secured payments", "Photo check-in for every item"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <span className="grid size-5 place-items-center rounded-full bg-secondary text-primary">
                    <Check className="size-3" strokeWidth={3} aria-hidden />
                  </span>
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
            <div className="animate-clip-reveal relative aspect-[5/4] overflow-hidden rounded-[2rem] shadow-float sm:aspect-[6/5] lg:aspect-[4/4.3]">
              <div data-parallax="0.14" className="absolute -inset-y-[8%] inset-x-0">
                <Image src={storageUnits} alt="A row of storage units with green roller doors" fill preload sizes="(min-width: 1024px) 46vw, 100vw" placeholder="blur" className="object-cover object-[30%_center]" />
              </div>
              <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-forest/40 via-transparent to-transparent" />
            </div>
            <AvailabilityPreview listings={featured.slice(0, 3)} />
            <div className="animate-float-in absolute -right-2 top-6 hidden items-center gap-2.5 rounded-2xl border border-white/60 bg-white/90 px-3.5 py-2.5 text-sm shadow-lift backdrop-blur [animation-delay:900ms] sm:flex lg:-right-6">
              <span className="grid size-8 place-items-center rounded-xl bg-[#f6eddf] text-[#7a5525]">
                <Camera className="size-4" aria-hidden />
              </span>
              <span className="leading-tight">
                <span className="block font-semibold">Itemised check-in</span>
                <span className="text-xs text-muted-foreground">Photos of every item</span>
              </span>
            </div>
          </div>
        </div>

        <div className="container-page relative z-10 pb-16 lg:pb-24" id="search">
          <h2 className="sr-only">Search storage</h2>
          <div className="animate-fade-up [animation-delay:500ms]">
            <HeroSearch locations={locations} />
          </div>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Not sure how much space you need?{" "}
            <Link href="/assistant" className="font-medium text-primary underline-offset-4 hover:underline">
              Describe it to the storage assistant
            </Link>
          </p>
        </div>
      </section>

      {/* ───────────────── How it works ───────────────── */}
      <section id="how-it-works" className="scroll-mt-20 bg-sand py-20 lg:py-28">
        <div className="container-page">
          <SectionHeading eyebrow="How STORESPACE works" title="From search to safely stored, in four steps." body="No calls, no haggling, no guessing what it will cost." />
          <ol className="relative mt-14 grid gap-10 lg:grid-cols-4 lg:gap-8">
            {/* Track: vertical on phones, horizontal on large screens */}
            <span aria-hidden className="absolute bottom-6 left-[1.4rem] top-6 w-px bg-sand-deep lg:bottom-auto lg:left-6 lg:right-6 lg:top-[1.4rem] lg:h-px lg:w-auto" />
            <span
              aria-hidden
              data-progress-line
              className="absolute bottom-6 left-[1.4rem] top-6 w-px origin-top bg-primary lg:bottom-auto lg:left-6 lg:right-6 lg:top-[1.4rem] lg:h-px lg:w-auto lg:origin-left"
            />
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative flex gap-5 lg:block">
                <span className="relative z-10 grid size-11 shrink-0 place-items-center rounded-full bg-primary font-display text-sm font-bold text-primary-foreground ring-8 ring-sand">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="lg:mt-7">
                  <s.icon className="mb-3 hidden size-6 text-emerald lg:block" aria-hidden />
                  <h3 className="text-lg font-semibold">{s.title}</h3>
                  <p className="mt-2 text-[0.95rem] leading-relaxed text-muted-foreground">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ───────────────── Explore storage options ───────────────── */}
      <section className="py-20 lg:py-28">
        <div className="container-page">
          <SectionHeading eyebrow="Explore storage options" title="Store a suitcase or a whole room." body="Pay per item for a few things, or rent shared or private space for more." />
          <div className="mt-12 grid gap-5 lg:grid-cols-2" data-reveal-stagger>
            <WayToStore
              icon={Luggage}
              title="Item-based storage"
              body="Pay per suitcase, carton or appliance, up to a maximum size. Ideal for a few belongings over a holiday or semester break."
              href="/search?model=item"
              cta="Browse item storage"
            />
            <WayToStore
              icon={Warehouse}
              title="Space-based storage"
              body="Rent an area by the square metre or cubic metre, shared or private to you. Ideal for moving house, renovations or stock."
              href="/search?model=space"
              cta="Browse space rentals"
            />
          </div>
          <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4" data-reveal-stagger>
            {(Object.keys(CATEGORY_LABELS) as StorageCategory[]).map((c) => {
              const Icon = CATEGORY_ICONS[c];
              return (
                <li key={c}>
                  <Link
                    href={`/search?category=${c}`}
                    className="group flex h-full items-center gap-3 rounded-2xl border border-border/80 bg-card p-3.5 text-sm font-semibold shadow-soft transition-[transform,box-shadow,border-color] duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-lift sm:p-4"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="leading-snug">{CATEGORY_LABELS[c]}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* ───────────────── Available now (real listings) ───────────────── */}
      <section className="pb-20 lg:pb-28">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <SectionHeading eyebrow="Available now" title="Verified spaces with room to spare." className="max-w-2xl" />
            {featured.length > 0 && (
              <Button asChild variant="outline">
                <Link href="/search">
                  View all storage <ArrowRight aria-hidden />
                </Link>
              </Button>
            )}
          </div>
          <div className="mt-10">
            {featured.length > 0 ? (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" data-reveal-stagger>
                {featured.map((l) => (
                  <ListingCard key={l.id} listing={l} />
                ))}
              </div>
            ) : (
              <div className="grid overflow-hidden rounded-3xl border border-border/80 bg-card shadow-soft md:grid-cols-2">
                <ListingPlaceholder model="space" className="min-h-56" />
                <div className="p-8 sm:p-10">
                  <h3 className="text-2xl font-semibold">Our first spaces are being verified.</h3>
                  <p className="mt-3 leading-relaxed text-muted-foreground">
                    Every provider is identity-checked and every listing reviewed before it appears here. Check back soon, or list your own space.
                  </p>
                  <Button asChild className="mt-6">
                    <Link href="/become-a-provider">Become a provider</Link>
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ───────────────── Individuals & businesses ───────────────── */}
      <section className="bg-sand py-20 lg:py-28">
        <div className="container-page space-y-20 lg:space-y-28">
          <Editorial
            image={packingAtHome}
            alt="A woman packing belongings into cardboard boxes at home"
            eyebrow="For individuals"
            title="Room to breathe between chapters."
            body="Moving flats, travelling, between semesters or simply out of space at home. Book by the day, week or month and only pay for what you store."
            points={["Store from one suitcase upwards", "Drop off yourself or request a pickup", "Collect with a one-time code"]}
            href="/search?model=item"
            cta="Find personal storage"
          />
          <Editorial
            id="businesses"
            reverse
            image={businessPacking}
            alt="A small business owner packing an order into a box"
            eyebrow="For businesses"
            title="Overflow stock without a long lease."
            body="Keep inventory, equipment and archives close to your customers. Rent shared or private space monthly, and see every check-in and release on record."
            points={["Private or shared space by area or volume", "Monthly billing on longer stays", "An audit trail for every movement"]}
            href="/search?model=space"
            cta="Find business storage"
            icon={Building2}
          />
        </div>
      </section>

      {/* ───────────────── Pickup & delivery ───────────────── */}
      <section className="relative overflow-hidden bg-forest py-20 text-forest-foreground lg:py-28">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(50%_60%_at_100%_0%,rgb(31_122_85/0.35),transparent_70%)]" />
        <div className="container-page relative grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
          <div data-reveal="image" className="relative aspect-[4/3] overflow-hidden rounded-[2rem]">
            <div data-parallax="0.1" className="absolute -inset-y-[6%] inset-x-0">
              <Image src={truckLoading} alt="Goods being loaded into a truck with a forklift" fill sizes="(min-width: 1024px) 45vw, 100vw" placeholder="blur" className="object-cover" />
            </div>
          </div>
          <div>
            <p className="eyebrow text-[#9fd3b8]!">Pickup and delivery</p>
            <h2 className="mt-3 text-[clamp(2rem,4vw,3rem)] font-bold leading-[1.08] text-white">We can come to you, and bring it all back.</h2>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-forest-foreground/70">
              On listings that offer pickup, request a collection from your address at checkout. Transport is priced separately and shown before you pay.
            </p>
            <ol className="mt-9 space-y-5" data-reveal-stagger>
              {[
                [Truck, "Choose pickup at checkout", "Pick a preferred day and tell us where to collect from."],
                [PackageCheck, "Checked in with photos", "Each item is recorded on arrival, so you always know what's stored."],
                [CalendarRange, "Delivered back when you're ready", "Add return delivery and we'll bring everything home."],
              ].map(([Icon, title, body]) => {
                const I = Icon as LucideIcon;
                return (
                  <li key={title as string} className="flex gap-4">
                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/10 text-[#9fd3b8] ring-1 ring-white/10">
                      <I className="size-5" aria-hidden />
                    </span>
                    <span>
                      <span className="block font-semibold text-white">{title as string}</span>
                      <span className="mt-0.5 block text-sm leading-relaxed text-forest-foreground/65">{body as string}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </section>

      {/* ───────────────── Safety & trust ───────────────── */}
      <section className="py-20 lg:py-28">
        <div className="container-page grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <SectionHeading eyebrow="Safety and trust" title="Looked after like it's our own." body="Trust is built into every step, from who can list a space to how your things are released." />
            <div data-reveal="image" className="relative mt-10 hidden aspect-[5/4] overflow-hidden rounded-[2rem] lg:block">
              <Image src={labelledBins} alt="Shelves of labelled storage bins" fill sizes="40vw" placeholder="blur" className="object-cover" />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2" data-reveal-stagger>
            {TRUST.map((t) => (
              <div key={t.title} className="rounded-3xl border border-border/80 bg-card p-6 shadow-soft">
                <span className="grid size-11 place-items-center rounded-2xl bg-secondary text-primary">
                  <t.icon className="size-5" aria-hidden />
                </span>
                <h3 className="mt-5 text-[1.05rem] font-semibold">{t.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ───────────────── Providers ───────────────── */}
      <section className="pb-20 lg:pb-28">
        <div className="container-page">
          <div className="relative isolate overflow-hidden rounded-[2.25rem] bg-forest text-white">
            <div data-parallax="0.12" className="absolute -inset-y-[10%] inset-x-0 -z-10">
              <Image src={warehouseAisle} alt="" fill sizes="100vw" placeholder="blur" className="object-cover opacity-35" />
            </div>
            <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-forest via-forest/90 to-forest/40" />
            <div className="grid items-center gap-10 px-6 py-12 sm:px-12 sm:py-16 lg:grid-cols-[1.3fr_1fr] lg:px-16 lg:py-20">
              <div>
                <p className="eyebrow text-[#9fd3b8]!">Become a storage provider</p>
                <h2 className="mt-3 text-[clamp(2rem,4vw,3.1rem)] font-bold leading-[1.06]">Earn from the space you already have.</h2>
                <p className="mt-5 max-w-lg text-lg leading-relaxed text-white/75">
                  Spare room, warehouse, shop store or hostel space: list it, set your own prices and receive bookings from verified customers.
                </p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Button asChild size="lg" variant="inverse">
                    <Link href="/register?role=provider">Start your application</Link>
                  </Button>
                  <Button asChild size="lg" variant="inverse-outline">
                    <Link href="/become-a-provider">How it works for providers</Link>
                  </Button>
                </div>
              </div>
              <dl className="rounded-3xl border border-white/15 bg-white/[0.07] p-7 backdrop-blur-md">
                <dt className="text-sm text-white/70">On a {formatNaira(1_000_000)} booking, you earn</dt>
                <dd className="tnum mt-2 font-display text-5xl font-bold tracking-tight">{formatNaira(example.providerEarningKobo)}</dd>
                <dd className="mt-4 border-t border-white/10 pt-4 text-sm leading-relaxed text-white/65">
                  STORESPACE keeps a {formatPercentBps(settings.commissionBps)} service commission ({formatNaira(example.commissionKobo)}) on storage. Transport fees are
                  separate.
                </dd>
              </dl>
            </div>
          </div>
        </div>
      </section>

      {/* ───────────────── FAQ ───────────────── */}
      <section id="faq" className="scroll-mt-20 border-t border-border/70 bg-sand py-20 lg:py-28">
        <div className="container-page grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
          <SectionHeading eyebrow="Frequently asked questions" title="Questions, answered." body="Everything you need to know before you book or list a space." />
          <div className="divide-y divide-sand-deep border-y border-sand-deep">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-1 [&_summary::-webkit-details-marker]:hidden">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-xl py-4 text-[1.02rem] font-semibold transition-colors hover:text-primary">
                  {q}
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full border border-sand-deep text-lg leading-none text-muted-foreground transition-transform duration-300 group-open:rotate-45 group-open:bg-primary group-open:text-white">
                    +
                  </span>
                </summary>
                <p className="pb-5 pr-12 leading-relaxed text-muted-foreground">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ───────────────── Final call to action ───────────────── */}
      <section className="py-20 lg:py-24">
        <div className="container-page text-center" data-reveal="up">
          <h2 className="text-display mx-auto max-w-3xl text-[clamp(2.2rem,5vw,3.8rem)]">Make space for what&apos;s next.</h2>
          <p className="mx-auto mt-5 max-w-xl text-lg text-muted-foreground">Find verified storage near you and book in a few minutes.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Button asChild size="lg">
              <Link href="/search">
                Find storage <ArrowRight aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/become-a-provider">List your space</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}

/** Real availability from the database. Never padded with made-up listings. */
function AvailabilityPreview({ listings }: { listings: SearchResult[] }) {
  return (
    <div className="animate-float-in absolute -bottom-8 left-3 right-3 rounded-3xl border border-white/70 bg-white/92 p-4 shadow-float backdrop-blur-md [animation-delay:700ms] sm:left-6 sm:right-auto sm:w-[22rem] lg:-left-10 lg:bottom-10">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        <span className="animate-live-dot size-2 rounded-full bg-emerald" aria-hidden />
        {listings.length > 0 ? "Available today" : "Launching soon"}
      </p>
      {listings.length > 0 ? (
        <ul className="mt-3 space-y-1">
          {listings.map((l, i) => {
            const from = l.minMonthlyKobo ?? l.minWeeklyKobo ?? l.minDailyKobo;
            const per = l.minMonthlyKobo != null ? "mo" : l.minWeeklyKobo != null ? "wk" : "day";
            return (
              <li key={l.id} className="animate-fade-up" style={{ animationDelay: `${900 + i * 120}ms` }}>
                <Link href={`/storage/${l.slug}`} className="flex items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-muted">
                  <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-[#ece5d7] text-primary">
                    {l.photoUrl ? <Image src={l.photoUrl} alt="" width={40} height={40} className="size-full object-cover" /> : <Warehouse className="size-4" aria-hidden />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{l.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {l.area} · <span className="font-medium text-emerald">{l.availableUnits} free</span>
                    </span>
                  </span>
                  {from != null && (
                    <span className="tnum shrink-0 text-right text-sm font-bold">
                      {formatNaira(from)}
                      <span className="block text-[0.7rem] font-normal text-muted-foreground">from/{per}</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Our first verified providers are being reviewed now. Availability appears here the moment they go live.</p>
      )}
    </div>
  );
}

function SectionHeading({ eyebrow, title, body, className }: { eyebrow: string; title: string; body?: string; className?: string }) {
  return (
    <div className={className} data-reveal="up">
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="mt-3 max-w-2xl text-[clamp(1.9rem,3.6vw,2.9rem)] font-bold leading-[1.08]">{title}</h2>
      {body && <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted-foreground">{body}</p>}
    </div>
  );
}

function WayToStore({ icon: Icon, title, body, href, cta }: { icon: LucideIcon; title: string; body: string; href: string; cta: string }) {
  return (
    <Link
      href={href}
      className="group relative flex flex-col overflow-hidden rounded-3xl border border-border/80 bg-card p-7 shadow-soft transition-[transform,box-shadow] duration-500 ease-(--ease-out-quint) hover:-translate-y-1 hover:shadow-lift sm:p-9"
    >
      <span aria-hidden className="absolute -right-10 -top-10 size-40 rounded-full bg-secondary transition-transform duration-700 ease-(--ease-out-quint) group-hover:scale-125" />
      <span className="relative grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground">
        <Icon className="size-5" aria-hidden />
      </span>
      <h3 className="relative mt-6 text-2xl font-bold">{title}</h3>
      <p className="relative mt-3 max-w-md leading-relaxed text-muted-foreground">{body}</p>
      <span className="relative mt-6 inline-flex items-center gap-1.5 font-semibold text-primary">
        {cta} <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
      </span>
    </Link>
  );
}

function Editorial({
  id, reverse, image, alt, eyebrow, title, body, points, href, cta, icon: Icon = Scale,
}: {
  id?: string;
  reverse?: boolean;
  image: import("next/image").StaticImageData;
  alt: string;
  eyebrow: string;
  title: string;
  body: string;
  points: string[];
  href: string;
  cta: string;
  icon?: LucideIcon;
}) {
  return (
    <div id={id} className="grid scroll-mt-24 items-center gap-10 lg:grid-cols-2 lg:gap-20">
      <div data-reveal="image" className={`relative aspect-[4/3] overflow-hidden rounded-[2rem] shadow-lift ${reverse ? "lg:order-2" : ""}`}>
        <div data-parallax="0.1" className="absolute -inset-y-[6%] inset-x-0">
          <Image src={image} alt={alt} fill sizes="(min-width: 1024px) 45vw, 100vw" placeholder="blur" className="object-cover" />
        </div>
      </div>
      <div data-reveal="up">
        <p className="eyebrow flex items-center gap-2">
          <Icon className="size-4" aria-hidden /> {eyebrow}
        </p>
        <h2 className="mt-3 text-[clamp(1.9rem,3.6vw,2.8rem)] font-bold leading-[1.08]">{title}</h2>
        <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted-foreground">{body}</p>
        <ul className="mt-7 space-y-3">
          {points.map((p) => (
            <li key={p} className="flex items-center gap-3 font-medium">
              <span className="grid size-6 place-items-center rounded-full bg-primary text-primary-foreground">
                <Check className="size-3.5" strokeWidth={3} aria-hidden />
              </span>
              {p}
            </li>
          ))}
        </ul>
        <Button asChild className="mt-8">
          <Link href={href}>
            {cta} <ArrowRight aria-hidden />
          </Link>
        </Button>
      </div>
    </div>
  );
}
