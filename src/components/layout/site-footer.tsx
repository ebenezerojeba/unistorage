import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Logo } from "./logo";

export function SiteFooter() {
  return (
    <footer className="mt-auto bg-forest text-forest-foreground">
      <div className="container-page grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:py-16">
        <div className="space-y-4">
          <Logo tone="light" />
          <p className="max-w-xs text-sm leading-relaxed text-forest-foreground/65">
            Verified storage near you, booked in minutes. Short and long-term space for people and businesses across Nigeria.
          </p>
          <p className="flex items-center gap-2 text-xs text-forest-foreground/55">
            <ShieldCheck className="size-4 text-[#9fd3b8]" aria-hidden /> Payments secured by Paystack
          </p>
        </div>
        <FooterCol title="Customers" links={[["/search", "Find storage"], ["/#how-it-works", "How it works"], ["/#businesses", "For businesses"], ["/#faq", "FAQ"]]} />
        <FooterCol title="Providers" links={[["/become-a-provider", "Become a provider"], ["/register?role=provider", "Provider sign up"]]} />
        <FooterCol title="Company" links={[["/privacy", "Privacy policy"], ["/terms", "Terms of service"]]} />
      </div>
      <div className="border-t border-white/10">
        <div className="container-page flex flex-col gap-2 py-5 text-xs text-forest-foreground/50 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} STORESPACE. All rights reserved.</p>
          <p>Built in Nigeria.</p>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <h3 className="mb-4 text-xs font-semibold uppercase tracking-[0.14em] text-forest-foreground/50">{title}</h3>
      <ul className="space-y-2.5 text-sm">
        {links.map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="text-forest-foreground/80 transition-colors hover:text-white">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
