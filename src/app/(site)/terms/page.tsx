import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { ContactLine, LegalPage } from "@/components/shared/legal-page";
import { env } from "@/lib/env";
import { formatPercentBps } from "@/lib/utils";
import { getSettings } from "@/modules/admin/settings";
import { PRIVACY_POLICY_VERSION } from "@/modules/user/constants";

export const metadata: Metadata = { title: "Terms of service", description: "The terms that apply when you use STORESPACE." };

export default async function TermsPage() {
  await connection(); // live data from the database: render per request
  const settings = await getSettings();
  return (
    <LegalPage title="Terms of service" version={PRIVACY_POLICY_VERSION} updated="2026-01-01">
      <p>These terms apply to everyone who uses STORESPACE: customers who book storage, providers who offer it, and anyone browsing the site. By creating an account you agree to them and to our <Link href="/privacy">privacy policy</Link>.</p>

      <h2>1. What STORESPACE does</h2>
      <p>STORESPACE is a marketplace. We verify providers, list their storage, process payments and keep records of bookings and inventory. The storage itself is provided by the independent provider named on your booking.</p>

      <h2>2. Accounts</h2>
      <ul>
        <li>You must give accurate information and keep your password secure. You are responsible for activity on your account.</li>
        <li>Providers must complete verification before publishing listings. We may refuse, suspend or remove any provider or listing that does not meet our standards.</li>
      </ul>

      <h2>3. Bookings and prices</h2>
      <ul>
        <li>Prices are calculated by STORESPACE from the provider&apos;s published rates and saved with your booking. The price you agree to is the price you pay, even if the provider later changes their rates.</li>
        <li>Pickup and return delivery are transport services charged separately from storage.</li>
        <li>A booking is confirmed only after STORESPACE has verified your payment. Unpaid bookings may be released after the payment window expires.</li>
        <li>For bookings paid monthly, you authorise us to charge the card you used for each remaining month until the booking ends or is cancelled.</li>
      </ul>

      <h2>4. What you may store</h2>
      <p>You must not store anything illegal, dangerous, flammable, perishable, living, or that you do not have the right to store, including weapons, drugs, explosives, chemicals, cash or irreplaceable valuables. Providers may refuse items that break these rules or their house rules.</p>

      <h2>5. Check-in and collection</h2>
      <ul>
        <li>Providers record every item at check-in. Please check the inventory record and tell us promptly if anything is wrong.</li>
        <li>Belongings are released only after the provider verifies a valid one-time collection code. Never share your code with anyone you don&apos;t want to collect your belongings.</li>
        <li>Belongings must be collected by the end of the booking. Extended storage may be charged at the provider&apos;s rates.</li>
      </ul>

      <h2>6. Provider obligations</h2>
      <ul>
        <li>Keep stored belongings secure, dry and accessible during the published opening hours.</li>
        <li>Never release belongings without verifying the customer&apos;s collection code, and record every release.</li>
        <li>STORESPACE charges a service commission on storage fees (currently {formatPercentBps(settings.commissionBps)}). The rate on each booking is fixed when it is made. Earnings are paid out through settlements to your verified bank account.</li>
      </ul>

      <h2>7. Cancellations, refunds and disputes</h2>
      <p>Refunds are handled through the platform and returned to the original payment method. If something goes wrong with a booking, including damaged or missing items, open a dispute from your dashboard and we will review the records with both parties.</p>

      <h2>8. Liability</h2>
      <p>Providers are responsible for the care of belongings in their storage. STORESPACE is responsible for operating the platform with reasonable care and skill. Nothing in these terms limits rights you have under Nigerian consumer protection law, including the Federal Competition and Consumer Protection Act.</p>

      <h2>9. Governing law</h2>
      <p>These terms are governed by the laws of the Federal Republic of Nigeria.</p>

      <h2>10. Contact</h2>
      <p>Questions about these terms: <ContactLine email={env.supportEmail} />.</p>
    </LegalPage>
  );
}
