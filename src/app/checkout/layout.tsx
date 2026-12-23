import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";

export default function CheckoutLayout({ children }: LayoutProps<"/checkout">) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="min-h-[60vh] bg-muted/30">
        <div className="mx-auto max-w-4xl px-4 py-8">{children}</div>
      </main>
      <SiteFooter />
    </>
  );
}
