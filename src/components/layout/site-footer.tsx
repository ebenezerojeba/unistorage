import Link from "next/link";
import { Logo } from "./logo";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t bg-card">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 md:grid-cols-4">
        <div className="space-y-3">
          <Logo />
          <p className="text-sm text-muted-foreground">Trusted short and long-term storage across Lagos and Nigerian university communities.</p>
        </div>
        <FooterCol title="Customers" links={[["/search", "Find storage"], ["/#how-it-works", "How it works"], ["/#faq", "FAQ"]]} />
        <FooterCol title="Providers" links={[["/become-a-provider", "Become a provider"], ["/register?role=provider", "Provider sign up"]]} />
        <FooterCol title="Company" links={[["/privacy", "Privacy policy"], ["/terms", "Terms of service"]]} />
      </div>
      <div className="border-t py-4 text-center text-xs text-muted-foreground">© {new Date().getFullYear()} STORESPACE. Payments secured by Paystack.</div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      <ul className="space-y-2 text-sm text-muted-foreground">
        {links.map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="hover:text-foreground">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
