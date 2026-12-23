import * as React from "react";
import { formatDate } from "@/lib/utils";

/** Simple readable layout for policy documents. */
export function LegalPage({ title, version, updated, children }: { title: string; version: string; updated: string; children: React.ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Version {version} · Last updated {formatDate(updated)}
      </p>
      <div className="mt-8 space-y-4 text-[15px] leading-relaxed text-foreground/90 [&_a]:text-primary [&_a]:underline [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-foreground [&_h3]:mt-6 [&_h3]:font-semibold [&_li]:mt-1 [&_ul]:list-disc [&_ul]:pl-6">
        {children}
      </div>
    </article>
  );
}

export function ContactLine({ email }: { email?: string }) {
  return email ? (
    <a href={`mailto:${email}`}>{email}</a>
  ) : (
    <span>the contact options in your STORESPACE account (Account → Privacy &amp; data)</span>
  );
}
