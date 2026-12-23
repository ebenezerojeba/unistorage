import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { AiChat } from "@/components/ai/ai-chat";
import { Alert } from "@/components/ui/feedback";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { aiStatus } from "@/modules/ai/usage";

export const metadata: Metadata = { title: "Assistant" };

export default async function ProviderAssistantPage() {
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const status = await aiStatus();
  return (
    <>
      <PageHeader title="Assistant" description="Ask about your own bookings, items, collections, listings and earnings. It reads your dashboard data; it can't change anything." />
      <div className="max-w-3xl">
        {status.available ? (
          <AiChat
            endpoint="/api/provider/ai/assistant"
            intro="Ask me about your storage business. I only see your own data."
            placeholder="e.g. Which items am I still waiting to check in?"
            suggestions={["How much will my next payout be?", "Which bookings start this week?", "Which items haven't been checked in yet?", "Are any collections waiting for me?"]}
          />
        ) : (
          <Alert tone="info" title="The assistant isn't available right now">
            {status.message} Your dashboard pages show the same information.
          </Alert>
        )}
        <p className="mt-4 text-xs text-muted-foreground">Questions are sent to our AI provider (OpenAI) with your dashboard figures. Customer names and contact details are never included.</p>
      </div>
    </>
  );
}
