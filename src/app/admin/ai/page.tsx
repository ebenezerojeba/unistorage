import type { Metadata } from "next";
import Link from "next/link";
import { Activity, Coins, ShieldCheck, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { StatCard } from "@/components/shared/stat-card";
import { ActionButton } from "@/components/shared/action-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getSettings } from "@/modules/admin/settings";
import { AI_FEATURE_LABELS } from "@/modules/ai/constants";
import { computeSignals, latestBriefing } from "@/modules/ai/insights";
import { aiStatus, aiUsageSummary } from "@/modules/ai/usage";

export const metadata: Metadata = { title: "AI & insights" };

const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(micro < 10_000 ? 4 : 2)}`;
const SEVERITY_TONE = { high: "danger", medium: "warning", low: "neutral" } as const;

export default async function AdminAiPage() {
  await requirePageUser(["admin"]);
  const [status, usage, settings, signals, briefing] = await Promise.all([aiStatus(), aiUsageSummary(), getSettings(), computeSignals(), latestBriefing()]);
  const enabled = settings.aiEnabled !== false;
  const configured = !!usage.model;
  const budgetPct = Math.min(100, Math.round((usage.monthTokens / usage.monthBudget) * 100));
  const open = signals.filter((s) => !s.reviewed);
  const titles = new Map(signals.map((s) => [s.key, s.title]));

  return (
    <>
      <PageHeader
        title="AI & insights"
        description="Usage and cost of the AI features, rule-based warning signs, and an optional AI briefing. AI here is advisory: every action happens on the regular admin pages."
        actions={
          configured ? (
            <ActionButton
              endpoint="/api/admin/ai/settings"
              method="PATCH"
              body={{ enabled: !enabled }}
              variant={enabled ? "outline" : "default"}
              size="sm"
              confirm={
                enabled
                  ? { title: "Switch off AI features?", description: "The assistants, photo descriptions and briefings stop for everyone. Nothing else changes.", confirmLabel: "Switch off" }
                  : { title: "Switch AI features back on?", confirmLabel: "Switch on" }
              }
              successMessage={enabled ? "AI features switched off" : "AI features switched on"}
            >
              {enabled ? "Switch off AI" : "Switch on AI"}
            </ActionButton>
          ) : undefined
        }
      />

      {!configured && (
        <Alert tone="info" title="AI isn't set up" className="mb-6">
          Set OPENAI_API_KEY and OPENAI_MODEL on the server to turn on the storage assistant, photo descriptions, the provider assistant and briefings. The warning signs below work without AI.
        </Alert>
      )}
      {configured && !status.available && (
        <Alert tone="warning" title="AI features are paused" className="mb-6">
          {status.message}
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Status" value={status.available ? "On" : enabled ? "Paused" : "Off"} icon={Sparkles} hint={usage.model ? `Model: ${usage.model} · Photos: ${usage.visionModel ?? "off (no image model)"}` : "Not configured"} />
        <StatCard label="Requests today" value={usage.todayRequests} icon={Activity} hint={`Limit ${usage.dailyRequestsPerUser} per user per day`} />
        <StatCard label="Tokens this month" value={usage.monthTokens.toLocaleString("en-NG")} icon={Coins} hint={`${budgetPct}% of ${usage.monthBudget.toLocaleString("en-NG")} budget`} />
        <StatCard
          label="Est. cost this month"
          value={usage.monthCostMicroUsd !== undefined ? usd(usage.monthCostMicroUsd) : "—"}
          icon={Coins}
          hint={usage.monthCostMicroUsd !== undefined ? "From your configured token prices" : usage.pricesConfigured ? "Set AI_VISION_PRICE_* to include photo descriptions" : "Set AI_PRICE_* to estimate cost"}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Warning signs</CardTitle>
              <CardDescription>Fixed rules over live data, no AI involved. Marking one reviewed only records that you looked; take action on the linked page.</CardDescription>
            </CardHeader>
            <CardContent>
              {signals.length === 0 ? (
                <EmptyState icon={ShieldCheck} title="Nothing needs attention" description="No rule is flagging anything right now." />
              ) : (
                <ul className="divide-y">
                  {signals.map((s) => (
                    <li key={s.key} className="space-y-2 py-3 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={SEVERITY_TONE[s.severity]}>{s.severity}</Badge>
                        <p className="font-medium">{s.title}</p>
                        {s.reviewed && <Badge tone="success">reviewed</Badge>}
                      </div>
                      <p className="text-sm text-muted-foreground">{s.detail}</p>
                      {s.items.length > 0 && (
                        <ul className="space-y-0.5 text-sm">
                          {s.items.slice(0, 6).map((i) => (
                            <li key={i.label}>
                              <Link href={i.href} className="text-primary hover:underline">
                                {i.label}
                              </Link>
                            </li>
                          ))}
                          {s.items.length > 6 && <li className="text-muted-foreground">and {s.items.length - 6} more</li>}
                        </ul>
                      )}
                      {s.reviewed ? (
                        <p className="text-xs text-muted-foreground">
                          {s.reviewed.by}, {formatDate(s.reviewed.at, true)}: {s.reviewed.note}
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <ActionButton
                            endpoint="/api/admin/ai/signals"
                            body={{ key: s.key, fingerprint: s.fingerprint }}
                            size="sm"
                            variant="outline"
                            confirm={{ title: "Mark as reviewed", description: "This only records that you checked. It's shown again if the records involved change.", confirmLabel: "Mark reviewed" }}
                            reason={{ label: "What did you check or do?", required: true }}
                            successMessage="Marked as reviewed"
                          >
                            Mark reviewed
                          </ActionButton>
                          <Link href={s.link} className="inline-flex h-8 items-center text-sm font-medium text-primary hover:underline">
                            Open
                          </Link>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>AI briefing</CardTitle>
                <CardDescription>A plain-language summary of platform totals and the warning signs. Only totals are sent to the AI: no names, contacts or references.</CardDescription>
              </div>
              {status.available && (
                <ActionButton endpoint="/api/admin/ai/briefing" size="sm" successMessage="Briefing ready">
                  <Sparkles className="size-4" aria-hidden /> {briefing ? "New briefing" : "Generate briefing"}
                </ActionButton>
              )}
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {!briefing ? (
                <p className="text-muted-foreground">No briefing yet.</p>
              ) : (
                <>
                  <p className="font-medium">{briefing.headline}</p>
                  <p className="whitespace-pre-wrap text-muted-foreground">{briefing.summary}</p>
                  {briefing.priorities.length > 0 && (
                    <div>
                      <p className="font-medium">Suggested order</p>
                      <ol className="ml-5 list-decimal space-y-1">
                        {briefing.priorities.map((p) => (
                          <li key={p.signalKey}>
                            <span className="font-medium">{titles.get(p.signalKey) ?? p.signalKey}</span>
                            {!titles.has(p.signalKey) && <span className="text-muted-foreground"> (cleared since)</span>}: {p.why}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Generated {formatDate(briefing.createdAt, true)} by {briefing.generatedBy?.name ?? "an administrator"} with {briefing.model}. AI summaries can be wrong; check the figures on the linked pages.
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Usage this month</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <THead>
                  <tr>
                    <TH>Feature</TH>
                    <TH className="text-right">Requests</TH>
                    <TH className="text-right">Failed</TH>
                  </tr>
                </THead>
                <TBody>
                  {usage.rows.map((r) => (
                    <TR key={r.feature}>
                      <TD>
                        {AI_FEATURE_LABELS[r.feature]}
                        <span className="block text-xs text-muted-foreground">
                          {(r.inputTokens + r.outputTokens).toLocaleString("en-NG")} tokens{r.avgLatencyMs ? ` · ${(r.avgLatencyMs / 1000).toFixed(1)}s avg` : ""}
                          {r.costMicroUsd !== undefined && r.requests ? ` · ${usd(r.costMicroUsd)}` : ""}
                        </span>
                      </TD>
                      <TD className="text-right tabular-nums">{r.requests}</TD>
                      <TD className="text-right tabular-nums">{r.failed}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Guardrails this month</CardTitle>
              <CardDescription>Things the AI wrote that were removed before anyone saw them.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="flex justify-between">
                <span>Unverified listings dropped</span>
                <span className="tabular-nums">{usage.guardrails.droppedListings}</span>
              </p>
              <p className="flex justify-between">
                <span>Unverified prices removed</span>
                <span className="tabular-nums">{usage.guardrails.redactedAmounts}</span>
              </p>
              <p className="flex justify-between">
                <span>Unsafe links or priorities dropped</span>
                <span className="tabular-nums">{usage.guardrails.droppedLinks}</span>
              </p>
              {open.length > 0 && <p className="pt-2 text-xs text-muted-foreground">{open.length} warning sign(s) not yet reviewed.</p>}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
