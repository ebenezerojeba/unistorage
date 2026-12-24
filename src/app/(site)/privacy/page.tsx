import type { Metadata } from "next";
import Link from "next/link";
import { ContactLine, LegalPage } from "@/components/shared/legal-page";
import { env } from "@/lib/env";
import { aiConfig } from "@/modules/ai/usage";
import { PRIVACY_POLICY_VERSION } from "@/modules/user/constants";

export const metadata: Metadata = { title: "Privacy policy", description: "How STORESPACE collects, uses and protects your personal data." };

export default function PrivacyPage() {
  const email = env.supportEmail;
  const aiProvider = aiConfig.providerName;
  const visionProvider = aiConfig.visionProviderName;
  return (
    <LegalPage title="Privacy policy" version={PRIVACY_POLICY_VERSION} updated="2026-01-01">
      <p>
        This policy explains how STORESPACE (&quot;we&quot;, &quot;us&quot;) collects, uses, shares and protects personal data when you use our storage marketplace,
        in line with the Nigeria Data Protection Act 2023 (NDPA) and guidance from the Nigeria Data Protection Commission (NDPC).
      </p>

      <h2>1. Who we are</h2>
      <p>STORESPACE operates an online marketplace that connects people who need storage with verified storage providers. For the purposes of the NDPA we are the data controller for the personal data described below. You can contact us about privacy at <ContactLine email={email} />.</p>

      <h2>2. What we collect</h2>
      <ul>
        <li><strong>Account data:</strong> name, email address, phone number, password (stored only as a one-way hash), role, and your consent choices.</li>
        <li><strong>Booking data:</strong> the storage you book, dates, prices, pickup or delivery addresses and contact phone numbers.</li>
        <li><strong>Inventory data:</strong> descriptions, photos, condition notes and dimensions of the items you store, and records of who received and released them.</li>
        <li><strong>Payment data:</strong> payment references, amounts, status and the last four digits and brand of your card. Card numbers are handled by Paystack and never reach our servers.</li>
        <li><strong>Provider data:</strong> business details, CAC registration, identity and address documents, and payout bank details (account numbers are encrypted).</li>
        <li><strong>Technical data:</strong> IP address and browser information recorded in security logs, and an essential session cookie that keeps you signed in.</li>
      </ul>

      <h2>3. Why we use it and our lawful basis</h2>
      <ul>
        <li><strong>To provide the service (contract):</strong> creating your account, processing bookings and payments, arranging logistics, recording inventory and verifying collections.</li>
        <li><strong>To keep the platform safe (legitimate interests and legal obligation):</strong> verifying providers, preventing fraud and unauthorised collection, keeping audit logs and resolving disputes.</li>
        <li><strong>To meet legal obligations:</strong> keeping financial and tax records.</li>
        <li><strong>Marketing (consent):</strong> we send marketing messages only if you opt in, and you can withdraw consent at any time in your account.</li>
      </ul>

      <h2>4. Who we share it with</h2>
      <p>We share only what each party needs:</p>
      <ul>
        <li><strong>Storage providers</strong> see your name, phone number and booking and inventory details for bookings you make with them.</li>
        <li><strong>Logistics partners</strong> see the pickup or delivery address, contact phone number and item summary for jobs assigned to them.</li>
        <li><strong>Service providers</strong> who process data on our behalf under contract: Paystack (payments), Cloudinary (photo and document storage), MongoDB Atlas (database hosting), Vercel (application hosting), our email provider and, where enabled, our SMS provider.</li>
        <li><strong>Authorities</strong>, where we are required to by law.</li>
      </ul>
      <p>We do not sell personal data.</p>

      <h3>Optional AI features</h3>
      <p>
        If you use the storage assistant or the provider assistant, what you type is sent to {aiProvider}, our AI provider, to produce an answer, together with the marketplace or dashboard
        data needed to answer (for providers: your own bookings and earnings, without customer names or contact details). If you use &ldquo;Describe from photos&rdquo;, the photos you choose are
        sent to {visionProvider === aiProvider ? "the same provider" : visionProvider}. We ask our AI {visionProvider === aiProvider ? "provider" : "providers"} not to store the requests; under
        {visionProvider === aiProvider ? " its" : " their"} terms request data may still be kept for a limited period for abuse monitoring. STORESPACE does not keep your messages or the photos; we keep a usage record (which feature, when, and its size) to manage limits and costs.
        Administrator briefings send only platform totals, never names, contacts or references. AI suggestions are never used to decide a payment, booking, refund or account action: people and our
        normal checks do that. You don&apos;t have to use these features.
      </p>

      <h2>5. International transfers</h2>
      <p>Some of our service providers may process data outside Nigeria. Where they do, we rely on the transfer mechanisms permitted under Part VIII of the NDPA, such as adequacy or contractual safeguards.</p>

      <h2>6. How long we keep it</h2>
      <ul>
        <li>Account data: while your account is open, and removed or anonymised after an approved deletion request.</li>
        <li>Booking, inventory and payment records: kept for as long as the law requires for financial and tax purposes (generally six years), then deleted.</li>
        <li>Provider verification documents: for as long as the provider account is active and for a limited period after, to handle disputes.</li>
        <li>Security and audit logs: for as long as needed to investigate incidents and disputes.</li>
      </ul>

      <h2>7. Your rights</h2>
      <p>Under the NDPA you have the right to:</p>
      <ul>
        <li>be informed about how your data is used (this policy);</li>
        <li>access your data: download a copy at any time from <Link href="/account">Account → Privacy &amp; data</Link>;</li>
        <li>have inaccurate data corrected: update your profile in your account;</li>
        <li>have your data erased: request deletion from your account; we will confirm once belongings are collected and any legal retention period allows;</li>
        <li>restrict or object to processing, and withdraw consent for marketing at any time;</li>
        <li>data portability: the data export is a machine-readable JSON file;</li>
        <li>lodge a complaint with the Nigeria Data Protection Commission.</li>
      </ul>

      <h2>8. How we protect it</h2>
      <p>We use encrypted connections, one-way password hashing, encryption of bank details and payment authorisations, private storage for verification documents with short-lived access links, role-based access controls, rate limiting and audit logging. Collection codes are single-use and expire. If a breach is likely to put your rights at risk, we will notify the NDPC and affected users as the law requires.</p>

      <h2>9. Cookies</h2>
      <p>We use one essential cookie to keep you signed in. We do not use advertising cookies.</p>

      <h2>10. Changes to this policy</h2>
      <p>If we make material changes we will notify you in the app and update the version number above.</p>
    </LegalPage>
  );
}
