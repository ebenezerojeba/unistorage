import Link from "next/link";
import { getCurrentUser, dashboardPath } from "@/modules/auth/session";
import { Button } from "@/components/ui/button";
import { Logo } from "./logo";
import { MobileNav } from "./mobile-nav";
import { HeaderFrame } from "./header-frame";

const NAV = [
  { href: "/search", label: "Find storage" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#businesses", label: "For businesses" },
  { href: "/become-a-provider", label: "Become a provider" },
  { href: "/#faq", label: "FAQ" },
];

export async function SiteHeader() {
  const user = await getCurrentUser().catch(() => null);
  return (
    <HeaderFrame>
      <div className="container-page flex h-16 items-center justify-between gap-4 md:h-[4.5rem]">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-1 text-sm lg:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="rounded-full px-3.5 py-2 font-medium text-foreground/70 transition-colors hover:bg-foreground/[0.05] hover:text-foreground">
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-1.5 lg:flex">
          {user ? (
            <Button asChild size="sm">
              <Link href={dashboardPath(user.role)}>My dashboard</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/login">Sign in</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/register">Get started</Link>
              </Button>
            </>
          )}
        </div>
        <MobileNav links={NAV} signedIn={!!user} dashboardHref={user ? dashboardPath(user.role) : undefined} />
      </div>
    </HeaderFrame>
  );
}
