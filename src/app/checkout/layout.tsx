import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";

export default function CheckoutLayout({ children }: LayoutProps<"/checkout">) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="min-h-[60vh] bg-sand/50">
        <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8 lg:py-12">{children}</div>
      </main>
      <SiteFooter />
    </>
  );
}
