import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { BadgeCheck, Banknote, ClipboardList, FileCheck2, KeyRound, Landmark, ListChecks, Warehouse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNaira, splitCommission } from "@/lib/money";
import { formatPercentBps } from "@/lib/utils";
import { getSettings } from "@/modules/admin/settings";
import { DOCUMENT_LABELS, requiredDocuments } from "@/modules/provider/constants";

export const metadata: Metadata = {
  title: "Become a storage provider",
  description: "List your spare room, shop store or warehouse on STORESPACE and earn from bookings by verified customers.",
};

const STEPS = [
  { icon: ClipboardList, title: "Create your provider account", body: "Tell us whether you're an individual or a registered business and complete your profile." },
  { icon: FileCheck2, title: "Get verified", body: "Upload your documents and add the bank account for payouts. Our team reviews every application before you can publish listings." },
  { icon: Warehouse, title: "List your space", body: "Add your location, opening hours and photos, then set daily, weekly or monthly prices per item or per space." },
  { icon: ListChecks, title: "Receive bookings", body: "Customers pay upfront through Paystack before they arrive. You record each item at check-in with photos." },
  { icon: KeyRound, title: "Release safely", body: "Only release belongings after verifying the customer's one-time collection code. Every release is recorded." },
  { icon: Banknote, title: "Get paid", body: "Your earnings are recorded per booking and paid out to your verified bank account through approved settlements." },
];

export default async function BecomeProviderPage() {
  await connection(); // live data from the database: render per request
  const settings = await getSettings();
  const example = splitCommission(1_000_000, settings.commissionBps);
  const individual = requiredDocuments("individual");
  const business = requiredDocuments("business");

  return (
    <>
      <section className="border-b bg-gradient-to-b from-secondary/70 to-background">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <p className="text-sm font-medium uppercase tracking-wide text-primary">For storage providers</p>
          <h1 className="mt-2 max-w-2xl text-4xl font-semibold tracking-tight text-balance">Turn your unused space into steady income</h1>
          <p className="mt-4 max-w-xl text-lg text-muted-foreground">
            Students, families and businesses across Nigeria need somewhere safe to keep their belongings. List your space and set your own prices.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/register?role=provider">Start your application</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/login?next=/provider">I already have an account</Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-xl border bg-card p-5">
              <div className="flex items-center gap-3 text-primary">
                <span className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
                <s.icon className="size-5" aria-hidden />
              </div>
              <h3 className="mt-4 font-semibold">{s.title}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-y bg-card">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 md:grid-cols-2">
          <div>
            <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
              <BadgeCheck className="size-6 text-primary" aria-hidden /> What you&apos;ll need
            </h2>
            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              <div>
                <h3 className="font-semibold">Individuals</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                  {individual.map((d) => (
                    <li key={d}>{DOCUMENT_LABELS[d]}</li>
                  ))}
                  <li>Nigerian bank account for payouts</li>
                </ul>
              </div>
              <div>
                <h3 className="font-semibold">Businesses</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                  {business.map((d) => (
                    <li key={d}>{DOCUMENT_LABELS[d]}</li>
                  ))}
                  <li>CAC registration number</li>
                  <li>Nigerian bank account for payouts</li>
                </ul>
              </div>
            </div>
            <p className="mt-6 text-sm text-muted-foreground">
              Documents are stored privately and only viewed by our verification team. Your bank account number is encrypted.
            </p>
          </div>
          <div>
            <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
              <Landmark className="size-6 text-primary" aria-hidden /> What you earn
            </h2>
            <p className="mt-4 text-sm text-muted-foreground">
              You set your prices. STORESPACE keeps a {formatPercentBps(settings.commissionBps)} service commission on storage charges to cover payments, verification,
              customer support and marketing. Transport fees for pickup and return delivery are separate and don&apos;t reduce your earnings.
            </p>
            <dl className="mt-6 divide-y rounded-xl border bg-background text-sm">
              <div className="flex justify-between p-4">
                <dt>Customer pays for storage</dt>
                <dd className="font-medium tabular-nums">{formatNaira(1_000_000)}</dd>
              </div>
              <div className="flex justify-between p-4">
                <dt>STORESPACE commission ({formatPercentBps(settings.commissionBps)})</dt>
                <dd className="tabular-nums">− {formatNaira(example.commissionKobo)}</dd>
              </div>
              <div className="flex justify-between p-4 font-semibold">
                <dt>You earn</dt>
                <dd className="tabular-nums text-primary">{formatNaira(example.providerEarningKobo)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">The commission rate on each booking is fixed when the customer books.</p>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 text-center">
        <h2 className="text-2xl font-semibold tracking-tight">Ready to list your space?</h2>
        <p className="mt-2 text-muted-foreground">It takes about 10 minutes to apply.</p>
        <Button asChild size="lg" className="mt-6">
          <Link href="/register?role=provider">Become a Provider</Link>
        </Button>
      </section>
    </>
  );
}
